// VoiceData Desktop – Main-Prozess: Fenster, Menüleisten-Icon, Hintergrundbetrieb, IPC.
// Die Audioaufnahme läuft im (ggf. versteckten) Renderer; der Aufnahmestatus gehört dem Main-Prozess.
import fs from 'node:fs';
import path from 'node:path';
import {
  BrowserWindow,
  Menu,
  Tray,
  app,
  clipboard,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  nativeTheme,
  session,
  shell,
  systemPreferences,
} from 'electron';
import { catalogCount, searchCatalog } from '../../../src/lib/catalog';
import { extractFields } from '../../../src/lib/extract';
import { listOllamaModels } from '../../../src/lib/llm';
import type {
  CatalogShop,
  ParsedFields,
  PreviewData,
  TargetSystem,
  Transcript,
} from '../../../src/lib/types';
import type {
  ExportScope,
  AudioChunk,
  CaptureState,
  CalendarEventDraft,
  Creds,
  IntegrationTest,
  LocalModel,
  PrivacyPane,
  Session,
  SettingsPatch,
  ShareChannel,
  TaskInput,
  TaskSource,
  TaskStatus,
  ThemeMode,
} from '../shared/types';
import { IPC } from '../shared/types';
import { taskKey } from '../shared/tasks';
import { initCatalog } from './catalogStore';
import { getCreds, saveCreds } from './credentials';
import { getEngine } from './engines';
import { MeetingFinalizer } from './finalize';
import {
  confirmOrder,
  previewOrder,
  pushOrderToSheets,
  syncCatalog,
  syncShopwareInstanceIds,
  testIntegration,
} from './integrations';
import { downloadModel, modelStatus } from './models';
import { NoteStore } from './notes';
import { OrderStore } from './orders';
import { TranscriptionQueue } from './queue';
import { captureRegion, ocrImage } from './scan';
import { SessionStore, toMarkdown } from './sessions';
import { attachFilePromiseSupport } from './filePromise';
import { getLlmConfig, getSettings, isLlmConfigured, saveSettings } from './settings';
import { extractTasks } from './taskExtract';
import { extractCalendarEvents } from './calendarExtract';
import { listAppleCalendars, openIcsInCalendarApp, pushToAppleCalendar } from './appleCalendar';
import { TaskStore } from './tasks';
import { buildPayload, sendWebhook, validateWebhookUrl } from './webhook';
import { sendShareWebhook, sendTestShareWebhook } from './shareWebhook';

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let store: SessionStore;
let queue: TranscriptionQueue;
let finalizer: MeetingFinalizer;
let orders: OrderStore;
let tasks: TaskStore;
let notes: NoteStore;
let closeTimer: NodeJS.Timeout | undefined;

const TOGGLE_SHORTCUT = 'Control+Alt+V';

const send = (channel: string, payload: unknown) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
};

function showWindow(): void {
  if (!win) return;
  win.show();
  // Auch aus dem Hintergrund (anderes Programm aktiv) nach vorne holen.
  app.focus({ steal: true });
  win.focus();
}

function toggleWindow(): void {
  if (win?.isVisible() && win.isFocused()) win.hide();
  else showWindow();
}

function windowBgColor(): string {
  return nativeTheme.shouldUseDarkColors ? '#141415' : '#f5f5f4';
}

function applyNativeTheme(theme: ThemeMode): void {
  nativeTheme.themeSource = theme;
  if (win && !win.isDestroyed()) win.setBackgroundColor(windowBgColor());
}

function doneTaskKeysForSession(sessionId: string): Set<string> {
  if (!tasks) return new Set();
  return new Set(
    tasks
      .list()
      .filter((t) => t.status === 'done' && t.source?.sessionId === sessionId)
      .map((t) => taskKey(t.title)),
  );
}

function createWindow(show = true): BrowserWindow {
  const w = new BrowserWindow({
    width: 1040,
    height: 720,
    minWidth: 860,
    minHeight: 580,
    show,
    title: 'VoiceData Desktop',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    backgroundColor: windowBgColor(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      // Die Aufnahme-Pipeline lebt in diesem Renderer und muss auch versteckt weiterlaufen.
      backgroundThrottling: false,
    },
  });
  w.loadFile(path.join(__dirname, '..', 'static', 'index.html'));
  // Schließen (Button / Cmd+W) versteckt nur – die App läuft in der Menüleiste weiter.
  w.on('close', (e) => {
    if (isQuitting) return;
    e.preventDefault();
    w.hide();
  });
  // window.close() aus dem Renderer umgeht 'close' und zerstört das Fenster – dann versteckt
  // neu erzeugen, damit die Aufnahme weiterläuft.
  w.on('closed', () => {
    if (isQuitting) return;
    win = createWindow(false);
    win.webContents.once('did-finish-load', broadcastCapture);
  });
  // Renderer abgestürzt → neu laden und Aufnahme wieder aufnehmen.
  w.webContents.on('render-process-gone', () => {
    if (isQuitting) return;
    w.webContents.once('did-finish-load', broadcastCapture);
    w.reload();
  });
  return w;
}

function updateTray(): void {
  if (!tray) return;
  const enabled = getSettings().captureEnabled;
  tray.setTitle(enabled ? '● VD' : 'VD');
  tray.setToolTip(enabled ? 'VoiceData – Aufnahme läuft' : 'VoiceData – Aufnahme aus');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: 'Meeting-Aufnahme',
        type: 'checkbox',
        checked: enabled,
        click: (item) => {
          setCapture(item.checked).catch((e: Error) => {
            updateTray();
            showWindow();
            dialog.showErrorBox('Aufnahme nicht möglich', e.message);
          });
        },
      },
      {
        label: 'Fenster öffnen',
        accelerator: TOGGLE_SHORTCUT,
        registerAccelerator: false, // global registriert, nur als Hinweis im Menü
        click: showWindow,
      },
      { type: 'separator' },
      { label: 'Beenden', click: () => app.quit() },
    ]),
  );
}

function broadcastCapture(): void {
  const s = getSettings();
  const state: CaptureState = {
    enabled: s.captureEnabled,
    mic: s.captureEnabled && s.captureMic,
    system: s.captureEnabled && s.captureSystem,
  };
  send(IPC.captureState, state);
  updateTray();
}

async function setCapture(enabled: boolean): Promise<void> {
  clearInterval(closeTimer);
  if (enabled) {
    const s = getSettings();
    getEngine(s); // wirft bei fehlendem Key/Modell → Aufnahme bleibt aus
    if (!s.captureMic && !s.captureSystem) {
      throw new Error('Weder Mikrofon noch Systemaudio ausgewählt');
    }
    let micAllowed = s.captureMic;
    if (s.captureMic && process.platform === 'darwin') {
      micAllowed = await systemPreferences.askForMediaAccess('microphone');
    }
    if (s.captureMic && !micAllowed && !s.captureSystem) {
      throw new Error('Mikrofon-Zugriff verweigert');
    }
    saveSettings({ captureEnabled: true, captureMic: micAllowed });
    if (s.captureMic && !micAllowed) {
      // Mikrofon verweigert, Systemaudio läuft weiter – Einstellung bleibt sichtbar korrigiert.
      dialog.showErrorBox(
        'Mikrofon-Zugriff verweigert',
        'Es wird nur der Systemton aufgenommen. Zugriff in Systemeinstellungen › Datenschutz & Sicherheit › Mikrofon erlauben.',
      );
    }
    broadcastCapture();
    return;
  }
  saveSettings({ captureEnabled: false });
  broadcastCapture();
  // Renderer schickt nach dem Ausschalten noch die letzten Chunks (flush) –
  // Session erst schließen, wenn diese angekommen und transkribiert sind.
  const disabledAt = Date.now();
  closeTimer = setInterval(() => {
    const id = store.currentId;
    if (id && (Date.now() - disabledAt <= 2000 || queue.hasPending(id))) return;
    if (id) store.closeOpen();
    clearInterval(closeTimer);
  }, 1000);
}

function registerIpc(): void {
  ipcMain.handle(IPC.settingsGet, () => getSettings());
  ipcMain.handle(IPC.settingsSave, (_e, patch: SettingsPatch) => {
    // captureEnabled wird ausschließlich über setCapture gesteuert.
    const { captureEnabled: _ignored, ...rest } = patch;
    if (rest.webhookUrl) rest.webhookUrl = validateWebhookUrl(rest.webhookUrl);
    if (rest.slackWebhookUrl !== undefined) {
      rest.slackWebhookUrl = rest.slackWebhookUrl.trim()
        ? validateWebhookUrl(rest.slackWebhookUrl)
        : '';
    }
    if (rest.teamsWebhookUrl !== undefined) {
      rest.teamsWebhookUrl = rest.teamsWebhookUrl.trim()
        ? validateWebhookUrl(rest.teamsWebhookUrl)
        : '';
    }
    if (rest.webhookEnabled && !(rest.webhookUrl ?? getSettings().webhookUrl)) {
      throw new Error('Für n8n bitte eine Webhook-URL eintragen');
    }
    const saved = saveSettings(rest);
    if (rest.theme) applyNativeTheme(saved.theme);
    return saved;
  });
  ipcMain.handle(IPC.credsGet, () => getCreds());
  ipcMain.handle(IPC.credsSave, (_e, patch: Partial<Creds>) => saveCreds(patch));
  ipcMain.handle(IPC.integrationTest, (_e, kind: IntegrationTest) => testIntegration(kind));
  ipcMain.handle(IPC.ollamaModels, (_e, url: string) => listOllamaModels(url));
  ipcMain.handle(IPC.modelStatus, () => modelStatus());
  ipcMain.handle(IPC.modelDownload, (_e, model: LocalModel) =>
    downloadModel(model, (received, total) => send(IPC.modelProgress, { model, received, total })),
  );
  ipcMain.handle(IPC.captureSet, (_e, enabled: boolean) => setCapture(enabled));
  ipcMain.on(IPC.captureChunk, (_e, chunk: AudioChunk) => queue.enqueue(chunk));
  ipcMain.handle(IPC.sessionsList, () => store.list());
  ipcMain.handle(IPC.sessionsGet, (_e, id: string) => store.get(id));
  ipcMain.handle(IPC.sessionsRename, (_e, id: string, title: string) => store.rename(id, title));
  ipcMain.handle(IPC.sessionsDelete, (_e, id: string) => store.delete(id));
  ipcMain.handle(IPC.sessionsRetry, (_e, id: string) => queue.retryFailed(id));
  ipcMain.handle(IPC.sessionsCopy, (_e, id: string) => {
    const s = store.get(id);
    if (s) clipboard.writeText(toMarkdown(s, doneTaskKeysForSession(id)));
  });
  ipcMain.handle(IPC.sessionsExport, async (_e, id: string) => {
    const s = store.get(id);
    if (!s || !win) return false;
    const res = await dialog.showSaveDialog(win, {
      defaultPath: `${s.title.replace(/[/\\:*?"<>|]/g, '-')}.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (res.canceled || !res.filePath) return false;
    fs.writeFileSync(res.filePath, toMarkdown(s, doneTaskKeysForSession(id)), 'utf8');
    return true;
  });
  ipcMain.handle(IPC.sessionsSummarize, (_e, id: string) => finalizer.summarize(id));
  ipcMain.handle(IPC.sessionsSendWebhook, (_e, id: string) => finalizer.sendWebhook(id));
  ipcMain.handle(IPC.webhookTest, (_e, url: string) => {
    const now = Date.now();
    const sample: Session = {
      id: 'test',
      title: 'VoiceData Test-Meeting',
      startedAt: now - 60_000,
      endedAt: now,
      segments: [
        {
          id: 'test-1',
          channel: 'system',
          startedAt: now - 50_000,
          endedAt: now - 45_000,
          voicedMs: 4000,
          text: 'Dies ist ein Test des VoiceData-Webhooks.',
          status: 'ok',
        },
      ],
    };
    return sendWebhook(url, buildPayload(sample, 'test'));
  });
  ipcMain.handle(
    IPC.sessionShareWebhook,
    (_e, id: string, channel: ShareChannel, scope: ExportScope) => {
      const s = store.get(id);
      if (!s) throw new Error('Meeting nicht gefunden');
      const settings = getSettings();
      const url = channel === 'slack' ? settings.slackWebhookUrl : settings.teamsWebhookUrl;
      return sendShareWebhook(channel, url, s, scope, doneTaskKeysForSession(id));
    },
  );
  ipcMain.handle(IPC.shareWebhookTest, (_e, channel: ShareChannel, url: string) =>
    sendTestShareWebhook(channel, url),
  );
  registerOrderIpc();
  registerOrganizerIpc();
}

// Diktat bzw. Meeting-Text → Bestellfelder (KI) → als Entwurf speichern.
async function createOrder(text: string): Promise<Transcript> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('Kein Text erkannt – bitte erneut diktieren.');
  const fields = await extractFields(trimmed, getLlmConfig());
  return orders.save(trimmed, fields);
}

function registerOrderIpc(): void {
  ipcMain.handle(IPC.catalogSync, (_e, shop: CatalogShop) => syncCatalog(shop));
  ipcMain.handle(IPC.catalogCounts, () => ({
    shopware: catalogCount('shopware'),
    shopify: catalogCount('shopify'),
    tiktok_shop: catalogCount('tiktok_shop'),
  }));
  ipcMain.handle(IPC.catalogSearch, (_e, shop: CatalogShop, query: string, limit: number) =>
    searchCatalog(shop, query, limit),
  );
  ipcMain.handle(IPC.shopwareSyncIds, () => syncShopwareInstanceIds());
  ipcMain.handle(IPC.orderFromAudio, async (_e, pcm: Float32Array) =>
    createOrder(await transcribeMemo(pcm)),
  );
  ipcMain.handle(IPC.orderFromText, (_e, text: string) => createOrder(text));
  ipcMain.handle(IPC.ordersList, () => orders.list());
  ipcMain.handle(IPC.ordersUpdateFields, (_e, id: string, fields: ParsedFields) =>
    orders.updateFields(id, fields),
  );
  ipcMain.handle(IPC.ordersDelete, (_e, id: string) => orders.delete(id));
  ipcMain.handle(IPC.ordersDeleteAll, () => orders.deleteAll());
  ipcMain.handle(IPC.ordersMarkSent, (_e, id: string, target: TargetSystem, info: string) =>
    orders.markSent(id, target, info),
  );
  ipcMain.handle(IPC.orderPreview, (_e, target: TargetSystem, fields: ParsedFields) =>
    previewOrder(target, fields),
  );
  ipcMain.handle(
    IPC.orderConfirm,
    async (
      _e,
      target: TargetSystem,
      fields: ParsedFields,
      preview: PreviewData,
      transcriptId: string | null,
    ) => {
      const message = await confirmOrder(target, fields, preview);
      if (transcriptId) orders.markSent(transcriptId, target, message);
      return message;
    },
  );
  ipcMain.handle(
    IPC.orderSheetsPush,
    async (_e, fields: ParsedFields, transcriptId: string | null) => {
      const message = await pushOrderToSheets(fields);
      if (transcriptId) orders.markSent(transcriptId, 'google_sheets', message);
      return message;
    },
  );
  ipcMain.handle(IPC.saveCsv, async (_e, csv: string) => {
    if (!win) return false;
    const res = await dialog.showSaveDialog(win, {
      defaultPath: `voicedata_bestellung_${new Date().toISOString().slice(0, 10)}.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (res.canceled || !res.filePath) return false;
    const withBom = csv.startsWith('\uFEFF') ? csv : `\uFEFF${csv}`;
    fs.writeFileSync(res.filePath, withBom, 'utf8');
    return true;
  });
  ipcMain.handle(IPC.saveTextFile, async (_e, defaultName: string, content: string) => {
    if (!win) return false;
    const safeName = path.basename(defaultName).replace(/[/\\:*?"<>|]/g, '-') || 'export.txt';
    const ext = path.extname(safeName).toLowerCase();
    const filters =
      ext === '.csv'
        ? [{ name: 'CSV', extensions: ['csv'] }]
        : ext === '.md'
          ? [{ name: 'Markdown', extensions: ['md'] }]
          : ext === '.srt'
            ? [{ name: 'SubRip Untertitel (.srt)', extensions: ['srt'] }]
            : ext === '.vtt'
              ? [{ name: 'WebVTT Untertitel (.vtt)', extensions: ['vtt'] }]
              : ext === '.json'
                ? [{ name: 'JSON', extensions: ['json'] }]
                : [{ name: 'Text', extensions: ['txt'] }];
    const res = await dialog.showSaveDialog(win, { defaultPath: safeName, filters });
    if (res.canceled || !res.filePath) return false;
    const payload =
      ext === '.csv' && !content.startsWith('\uFEFF') ? `\uFEFF${content}` : content;
    fs.writeFileSync(res.filePath, payload, 'utf8');
    return true;
  });
  ipcMain.handle(IPC.copyText, (_e, text: string) => clipboard.writeText(text));
  // Nur Mail-Entwürfe und Webseiten (Google Sheet) öffnen – keine beliebigen Protokolle.
  ipcMain.handle(IPC.openExternal, (_e, url: string) => {
    if (!/^(mailto:|https:\/\/)/i.test(url)) throw new Error('Link wird nicht unterstützt');
    return shell.openExternal(url);
  });
}

// Aufgaben-Board, Notizen, Diktat (Einsprechen) und Import (Scan, Bild) – auch für Bestellungen.
function registerOrganizerIpc(): void {
  const PRIVACY_URL: Record<PrivacyPane, string> = {
    screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
    microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
    calendar: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars',
  };
  ipcMain.handle(IPC.openPrivacy, (_e, pane: PrivacyPane) => {
    const url = PRIVACY_URL[pane];
    if (!url) throw new Error('Unbekannter Einstellungsbereich');
    return shell.openExternal(url);
  });

  ipcMain.handle(IPC.tasksList, () => tasks.list());
  ipcMain.handle(
    IPC.tasksAdd,
    (_e, items: TaskInput[], source?: TaskSource) => tasks.add(items, source),
  );
  ipcMain.handle(IPC.aiConfigured, () => isLlmConfigured());
  ipcMain.handle(IPC.tasksRename, (_e, id: string, title: string) => tasks.rename(id, title));
  ipcMain.handle(IPC.tasksMove, (_e, id: string, status: TaskStatus, index: number) =>
    tasks.move(id, status, index),
  );
  ipcMain.handle(IPC.tasksDelete, (_e, id: string) => tasks.delete(id));
  ipcMain.handle(IPC.notesList, () => notes.list());
  ipcMain.handle(IPC.notesCreate, (_e, text: string) => notes.create(text));
  ipcMain.handle(IPC.notesUpdate, (_e, id: string, text: string) => notes.update(id, text));
  ipcMain.handle(IPC.notesDelete, (_e, id: string) => notes.delete(id));
  ipcMain.handle(IPC.transcribe, (_e, pcm: Float32Array) => transcribeMemo(pcm));
  ipcMain.handle(IPC.scanCapture, () => captureRegion(win, showWindow));
  ipcMain.handle(IPC.ocrImage, (_e, bytes: Uint8Array, ext: string) => ocrImage(bytes, ext));
  ipcMain.handle(IPC.tasksFromText, (_e, text: string) => extractTasks(text, getLlmConfig()));
  ipcMain.handle(
    IPC.calendarExtract,
    (_e, text: string, referenceMs: number, fallbackTitle: string) =>
      extractCalendarEvents(
        text,
        referenceMs,
        fallbackTitle,
        isLlmConfigured() ? getLlmConfig() : null,
      ),
  );
  ipcMain.handle(IPC.appleCalendarsList, () => listAppleCalendars());
  ipcMain.handle(
    IPC.appleCalendarPush,
    (_e, events: CalendarEventDraft[], calendarId?: string) =>
      pushToAppleCalendar(events, calendarId),
  );
  ipcMain.handle(IPC.calendarOpenIcs, (_e, ics: string, title?: string) =>
    openIcsInCalendarApp(ics, title),
  );
  ipcMain.handle(IPC.saveIcs, async (_e, ics: string, defaultName?: string) => {
    if (!win) return false;
    const base = (defaultName || `voicedata_termine_${new Date().toISOString().slice(0, 10)}.ics`)
      .replace(/[/\\:*?"<>|]/g, '-')
      .trim();
    const filename = base.toLowerCase().endsWith('.ics') ? base : `${base}.ics`;
    const res = await dialog.showSaveDialog(win, {
      defaultPath: filename,
      filters: [{ name: 'iCalendar (.ics)', extensions: ['ics'] }],
    });
    if (res.canceled || !res.filePath) return false;
    fs.writeFileSync(res.filePath, ics, 'utf8');
    return true;
  });
}

// Diktat (Bestellung, Aufgabe, Notiz) mit der eingestellten Engine transkribieren.
function transcribeMemo(pcm: Float32Array): Promise<string> {
  const settings = getSettings();
  return getEngine(settings).transcribe(pcm, { language: settings.language });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);

  app.whenReady().then(() => {
    const userData = app.getPath('userData');
    initCatalog(userData);
    orders = new OrderStore(userData);
    tasks = new TaskStore(userData);
    notes = new NoteStore(userData);
    store = new SessionStore(path.join(userData, 'sessions'), (id) => {
      void finalizer.onClosed(id);
    });
    queue = new TranscriptionQueue(store, getSettings, send);
    finalizer = new MeetingFinalizer(store, queue, send, doneTaskKeysForSession);

    // Systemton (Loopback) für getDisplayMedia – ab Electron 39 nativ, macOS ≥ 14.2 via CoreAudio Tap.
    session.defaultSession.setDisplayMediaRequestHandler(async (_req, callback) => {
      try {
        const [source] = await desktopCapturer.getSources({ types: ['screen'] });
        if (source) callback({ video: source, audio: 'loopback' });
        else callback({});
      } catch {
        callback({});
      }
    });
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
      callback(
        (permission === 'media' || permission === 'display-capture') && wc === win?.webContents,
      );
    });

    registerIpc();
    applyNativeTheme(getSettings().theme);
    win = createWindow();
    attachFilePromiseSupport(win, send);
    tray = new Tray(nativeImage.createEmpty());
    updateTray();

    nativeTheme.on('updated', () => {
      if (win && !win.isDestroyed()) win.setBackgroundColor(windowBgColor());
    });

    if (!globalShortcut.register(TOGGLE_SHORTCUT, toggleWindow)) {
      console.error(`Tastenkürzel ${TOGGLE_SHORTCUT} ist von einem anderen Programm belegt.`);
    }

    // Nach Neustart automatisch weiter aufnehmen, falls die Funktion aktiv war.
    win.webContents.once('did-finish-load', () => {
      if (!getSettings().captureEnabled) return;
      setCapture(true).catch((e: Error) => {
        saveSettings({ captureEnabled: false });
        broadcastCapture();
        showWindow();
        dialog.showErrorBox('Aufnahme konnte nicht fortgesetzt werden', e.message);
      });
    });

    setInterval(() => store.closeIfIdle(Date.now(), (id) => queue.hasPending(id)), 30_000);
  });

  app.on('activate', showWindow);
  // Kein automatisches Beenden ohne Fenster – Beenden nur über das Menüleisten-Icon.
  app.on('window-all-closed', () => {});
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('before-quit', () => {
    isQuitting = true;
    if (!queue) return;
    queue.drainToDisk();
    store.closeOpen(false);
  });
}
