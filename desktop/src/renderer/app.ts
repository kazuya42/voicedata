// Renderer-UI (Vanilla TS): Live-Transkript, Meeting-Archiv, Einstellungen.
// Bestellung/Transkripte (Funktionen der Mobil-App) liegen in orders.ts, Zugangsdaten in credsForm.ts.
import type {
  CaptureState,
  EngineId,
  Language,
  LocalModel,
  Segment,
  Session,
  Settings,
  Task,
  TaskSource,
  ThemeMode,
  ToggleableView,
} from '../shared/types';
import { SPEAKER_LABEL, TOGGLEABLE_VIEWS } from '../shared/types';
import { taskKey } from '../shared/tasks';
import { sessionToNoteText } from '../shared/exports';
import { formatClock } from '../shared/format';
import { computeMetrics } from '../shared/metrics';
import { calendarIconTitle, openCalendarFromMeeting } from './calendarModal';
import { CaptureController } from './capture';
import { collectAiSettings, collectCreds, initCredsForm, loadCredsForm } from './credsForm';
import type { View } from './dom';
import { $, VIEWS, button, el, errorMessage, setBannerSetupHandler, showBanner, vd } from './dom';
import { icon, setButtonContent } from './icons';
import { initOrders, openOrderFromText, renderOrdersList } from './orders';
import { setImportNavigator } from './import';
import { createNoteFromMeeting, initNotes, renderNotes } from './notes';
import { openShareModal } from './shareModal';
import {
  actionItemsSection,
  addQuickTaskFromSegment,
  createTasksFromMeeting,
  initTasks,
  renderBoard,
} from './tasks';

// ---------- Navigation & Bereichs-Sichtbarkeit ----------
setBannerSetupHandler((target) => {
  showView('settings');
  window.setTimeout(() => {
    if (target === 'whisper') {
      $('model-download').scrollIntoView({ behavior: 'smooth', block: 'center' });
      $<HTMLButtonElement>('model-download').click();
    } else if (target === 'ollama') {
      $<HTMLSelectElement>('ai-provider').value = 'ollama';
      $<HTMLSelectElement>('ai-provider').dispatchEvent(new Event('change'));
      $('ai-setup-hint').scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      $('ai-provider').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, 80);
});

let currentView: View = 'live';
let hiddenViews: ToggleableView[] = [];

function isViewEnabled(view: View): boolean {
  if (view === 'settings') return true;
  return !hiddenViews.includes(view as ToggleableView);
}

function firstEnabledView(): View {
  return TOGGLEABLE_VIEWS.find((v) => !hiddenViews.includes(v)) ?? 'settings';
}

function collectHiddenViewsFromDom(): ToggleableView[] {
  const out: ToggleableView[] = [];
  for (const box of document.querySelectorAll<HTMLInputElement>('input[data-nav-view]')) {
    const v = box.dataset.navView as ToggleableView;
    if (TOGGLEABLE_VIEWS.includes(v) && !box.checked) out.push(v);
  }
  return out;
}

function applyNavVisibility(hidden: ToggleableView[] = []): void {
  hiddenViews = Array.isArray(hidden)
    ? hidden.filter((v): v is ToggleableView => TOGGLEABLE_VIEWS.includes(v))
    : [];
  const hiddenSet = new Set<string>(hiddenViews);

  for (const btn of document.querySelectorAll<HTMLButtonElement>('.sidebar-nav button[data-view]')) {
    const v = btn.dataset.view as View;
    if (v === 'settings') continue;
    btn.classList.toggle('hidden', hiddenSet.has(v));
  }

  for (const box of document.querySelectorAll<HTMLInputElement>('input[data-nav-view]')) {
    const v = box.dataset.navView as ToggleableView;
    box.checked = !hiddenSet.has(v);
  }

  document.body.dataset.hideTasks = String(hiddenSet.has('tasks'));
  document.body.dataset.hideNotes = String(hiddenSet.has('notes'));
  document.body.dataset.hideOrder = String(hiddenSet.has('order'));

  $('detail-tasks').classList.toggle('hidden', hiddenSet.has('tasks'));
  $('detail-note').classList.toggle('hidden', hiddenSet.has('notes'));
  $('detail-order').classList.toggle('hidden', hiddenSet.has('order'));

  if (!isViewEnabled(currentView)) {
    showView(firstEnabledView());
  }
}

export function showView(view: View): void {
  const targetView = isViewEnabled(view) ? view : firstEnabledView();
  currentView = targetView;
  for (const btn of document.querySelectorAll<HTMLButtonElement>('nav button')) {
    btn.classList.toggle('active', btn.dataset.view === targetView);
  }
  for (const v of VIEWS) {
    $(`view-${v}`).classList.toggle('hidden', v !== targetView);
  }
  if (targetView === 'meetings') void renderSessions();
  if (targetView === 'orders') void renderOrdersList();
  if (targetView === 'tasks') void renderBoard();
  if (targetView === 'notes') void renderNotes();
  if (targetView === 'settings') void loadSettingsForm();
}
for (const btn of document.querySelectorAll<HTMLButtonElement>('nav button')) {
  btn.addEventListener('click', () => showView(btn.dataset.view as View));
}
initOrders(showView);
setImportNavigator(showView, isViewEnabled);
initCredsForm();
initTasks((sessionId) => {
  showView('meetings');
  void openDetail(sessionId);
});
initNotes();

// ---------- Theme ----------
const lightMedia = window.matchMedia('(prefers-color-scheme: light)');

function effectiveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'system') return lightMedia.matches ? 'light' : 'dark';
  return mode;
}

function applyTheme(mode: ThemeMode): void {
  const resolved = effectiveTheme(mode);
  document.documentElement.dataset.theme = resolved;
  const toggleBtn = $<HTMLButtonElement>('theme-toggle');
  toggleBtn.replaceChildren(icon(resolved === 'dark' ? 'sun' : 'moon'));
  const nextLabel =
    resolved === 'dark' ? 'Zu hellem Modus wechseln' : 'Zu dunklem Modus wechseln';
  toggleBtn.title = nextLabel;
  toggleBtn.setAttribute('aria-label', nextLabel);
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="theme"]')) {
    r.checked = r.value === mode;
  }
}

lightMedia.addEventListener('change', () => {
  if (settings?.theme === 'system') applyTheme('system');
});

$('theme-toggle').addEventListener('click', async () => {
  const current = effectiveTheme(settings?.theme ?? 'dark');
  const next: ThemeMode = current === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  settings = await vd.saveSettings({ theme: next });
});

for (const r of document.querySelectorAll<HTMLInputElement>('input[name="theme"]')) {
  r.addEventListener('change', () => {
    if (r.checked) {
      const mode = r.value as ThemeMode;
      applyTheme(mode);
      void (async () => {
        settings = await vd.saveSettings({ theme: mode });
      })();
    }
  });
}

// Synchronous initial apply before init()
applyTheme('dark');

const savedSegmentNotes = new Set<string>();
const savedSegmentEvents = new Set<string>();

// ---------- Transkript-Zeilen ----------
function segmentRow(seg: Segment, source?: TaskSource, existingTaskKeys?: ReadonlySet<string>): HTMLElement {
  const row = document.createElement('div');
  row.className = `row ${seg.channel}${seg.status === 'failed' ? ' failed' : ''}`;
  row.dataset.id = seg.id;
  row.dataset.start = String(seg.startedAt);
  const time = document.createElement('span');
  time.className = 'time';
  time.textContent = formatClock(seg.startedAt);
  const speaker = document.createElement('span');
  speaker.className = 'speaker';
  const dot = document.createElement('span');
  dot.className = `channel-dot ${seg.channel}`;
  speaker.append(dot, document.createTextNode(SPEAKER_LABEL[seg.channel]));
  const text = document.createElement('span');
  text.className = 'utterance';
  text.textContent =
    seg.status === 'ok' ? seg.text : `Transkription fehlgeschlagen: ${seg.error ?? 'unbekannt'}`;

  const actions = el('span', undefined, 'row-actions');
  if (seg.status === 'ok' && seg.text.trim()) {
    const taskBtn = el('button', undefined, 'icon-btn row-task-btn');
    taskBtn.type = 'button';
    taskBtn.title = 'Als Aufgabe anlegen';
    taskBtn.setAttribute('aria-label', 'Als Aufgabe anlegen');
    taskBtn.append(icon('check-square'));

    const alreadyTask = Boolean(existingTaskKeys?.has(taskKey(seg.text)));
    if (alreadyTask) {
      taskBtn.classList.add('saved');
      taskBtn.title = 'Bereits als Aufgabe im Board';
    }

    taskBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      void addQuickTaskFromSegment(seg.text, source)
        .then(() => {
          taskBtn.classList.add('saved');
          taskBtn.title = 'Im Aufgaben-Board gespeichert';
        })
        .catch((err) => showBanner(errorMessage(err), 'error'));
    });

    const noteBtn = el('button', undefined, 'icon-btn row-note-btn');
    noteBtn.type = 'button';
    noteBtn.title = 'Als Notiz speichern';
    noteBtn.setAttribute('aria-label', 'Als Notiz speichern');
    noteBtn.append(icon('notebook'));

    if (savedSegmentNotes.has(seg.id)) {
      noteBtn.classList.add('saved');
      noteBtn.title = 'Als Notiz gespeichert';
    }

    noteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const heading = source?.sessionTitle ?? 'Live-Mitschnitt';
      const noteBody = `${heading}\n\n[${formatClock(seg.startedAt)}] ${SPEAKER_LABEL[seg.channel]}: ${seg.text.trim()}`;
      void createNoteFromMeeting(noteBody, false)
        .then(() => {
          savedSegmentNotes.add(seg.id);
          noteBtn.classList.add('saved');
          noteBtn.title = 'Als Notiz gespeichert';
          showBanner('Ausschnitt als Notiz gespeichert', 'success');
        })
        .catch((err) => showBanner(errorMessage(err), 'error'));
    });

    const calBtn = el('button', undefined, 'icon-btn');
    calBtn.type = 'button';
    calBtn.title = calendarIconTitle(false);
    calBtn.setAttribute('aria-label', calendarIconTitle(false));
    calBtn.append(icon('calendar'));

    if (savedSegmentEvents.has(seg.id)) {
      calBtn.classList.add('saved');
      calBtn.title = calendarIconTitle(true);
    }

    calBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const heading = source?.sessionTitle ?? 'Meeting';
      void openCalendarFromMeeting(seg.text, seg.startedAt, heading)
        .then((exported) => {
          if (exported) {
            savedSegmentEvents.add(seg.id);
            calBtn.classList.add('saved');
            calBtn.title = calendarIconTitle(true);
          }
        })
        .catch((err) => showBanner(errorMessage(err), 'error'));
    });

    actions.append(taskBtn, noteBtn, calBtn);
  }

  row.append(time, speaker, text, actions);
  return row;
}

// Einfügen sortiert nach Startzeit; vorhandene Zeile (Retry) wird ersetzt.
function upsertRow(list: HTMLElement, seg: Segment, source?: TaskSource): void {
  const row = segmentRow(seg, source);
  const existing = list.querySelector<HTMLElement>(`[data-id="${CSS.escape(seg.id)}"]`);
  if (existing) {
    existing.replaceWith(row);
    return;
  }
  const after = Array.from(list.children).find(
    (c) => Number((c as HTMLElement).dataset.start) > seg.startedAt,
  );
  list.insertBefore(row, after ?? null);
}

// ---------- Live ----------
const liveList = $('live-list');
let liveSessionId: string | null = null;
let liveAutoScroll = true;
liveList.addEventListener('scroll', () => {
  liveAutoScroll = liveList.scrollHeight - liveList.scrollTop - liveList.clientHeight < 40;
});

function showLiveSegment(sessionId: string, seg: Segment): void {
  if (sessionId !== liveSessionId) {
    liveSessionId = sessionId;
    liveList.replaceChildren();
  }
  upsertRow(liveList, seg, { sessionId, sessionTitle: 'Live-Meeting' });
  if (liveAutoScroll) liveList.scrollTop = liveList.scrollHeight;
}

function updateMeterLevel(channel: 'mic' | 'system', level: number): void {
  $(`meter-${channel}-fill`).style.transform = `scaleX(${level.toFixed(3)})`;
}

let captureEnabled = false;
let captureStartedAt: number | null = null;
let timecodeTimer: number | undefined;
let micActive: boolean | null = null;
let systemActive: boolean | null = null;

function formatElapsed(ms: number): string {
  const s = Math.floor(ms / 1000);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function renderCaptureStatus(): void {
  const toggle = $<HTMLButtonElement>('capture-toggle');
  setButtonContent(
    toggle,
    captureEnabled ? 'square' : 'mic',
    captureEnabled ? 'Aufnahme beenden' : 'Meeting-Aufnahme starten',
  );
  toggle.classList.toggle('on', captureEnabled);
  $('capture-status').textContent = captureEnabled ? 'Aufnahme läuft' : 'Aus';
  $('sidebar-dot').classList.toggle('live', captureEnabled);
  $('sidebar-status-text').textContent = captureEnabled ? 'Aufnahme läuft' : 'Bereit';
  $('mic-state').textContent = !captureEnabled
    ? 'Bereit'
    : micActive === true
      ? 'Aktiv'
      : micActive === false
        ? 'Kein Zugriff'
        : 'Aus';
  $('system-state').textContent = !captureEnabled
    ? 'Bereit'
    : systemActive === true
      ? 'Aktiv'
      : systemActive === false
        ? 'Kein Zugriff'
        : 'Aus';
}

const capture = new CaptureController((message) => showBanner(message, 'error'), updateMeterLevel);

async function applyCaptureState(state: CaptureState): Promise<void> {
  captureEnabled = state.enabled;
  micActive = state.mic;
  systemActive = state.system;
  if (captureEnabled && !captureStartedAt) {
    captureStartedAt = Date.now();
    clearInterval(timecodeTimer);
    timecodeTimer = window.setInterval(() => {
      if (captureStartedAt) {
        $('live-timecode').textContent = formatElapsed(Date.now() - captureStartedAt);
      }
    }, 1000);
  } else if (!captureEnabled) {
    captureStartedAt = null;
    clearInterval(timecodeTimer);
    $('live-timecode').textContent = '00:00:00';
    micActive = null;
    systemActive = null;
    updateMeterLevel('mic', 0);
    updateMeterLevel('system', 0);
  }
  renderCaptureStatus();
  if (!state.enabled) {
    await capture.stop();
    return;
  }
  const result = await capture.start({ mic: state.mic, system: state.system });
  micActive = result.mic;
  systemActive = result.system;
  if (result.errors.length) showBanner(result.errors.join('\n'), 'error');
  if (!result.mic && !result.system) {
    await vd.setCapture(false).catch(() => {});
    return;
  }
  renderCaptureStatus();
}

vd.onCaptureState((state) => {
  applyCaptureState(state).catch((e) => showBanner(errorMessage(e), 'error'));
});

$('capture-toggle').addEventListener('click', async () => {
  try {
    await vd.setCapture(!captureEnabled);
  } catch (e) {
    const msg = errorMessage(e);
    showBanner(msg, 'error');
    if (msg.includes('OpenAI-Key') || msg.includes('Modell')) showView('settings');
  }
});

vd.onQueue(({ pending }) => {
  $('queue-status').textContent = pending > 0 ? `Warteschlange: ${pending}` : '';
});

vd.onSegment(({ sessionId, segment }) => {
  showLiveSegment(sessionId, segment);
  if (!$('view-meetings').classList.contains('hidden')) {
    if (detailId === sessionId) upsertRow($('detail-list'), segment);
    else if (detailId === null) void renderSessions();
  }
});

// ---------- Meetings ----------
let detailId: string | null = null;

const formatDuration = (from: number, to: number | null) =>
  to === null ? 'läuft' : `${Math.max(1, Math.round((to - from) / 60_000))} min`;

async function renderSessions(): Promise<void> {
  detailId = null;
  $('session-detail').classList.add('hidden');
  $('meetings-head').classList.remove('hidden');
  const list = $('sessions-list');
  list.classList.remove('hidden');
  const sessions = await vd.listSessions();
  if (sessions.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'Noch keine Meetings aufgenommen';
    list.replaceChildren(empty);
    return;
  }
  list.replaceChildren(
    ...sessions.map((s) => {
      const card = document.createElement('div');
      card.className = 'card';
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          void openDetail(s.id);
        }
      });
      const title = document.createElement('div');
      title.className = 'title';
      title.textContent = s.title;
      const meta = document.createElement('div');
      meta.className = 'muted';
      meta.textContent = `${new Date(s.startedAt).toLocaleString('de-DE')} · ${formatDuration(s.startedAt, s.endedAt)} · ${s.segmentCount} Abschnitte${s.failedCount ? ` · ${s.failedCount} fehlgeschlagen` : ''}`;
      const preview = document.createElement('div');
      preview.className = 'preview';
      preview.textContent = s.preview;
      card.append(title, meta, preview);
      card.addEventListener('click', () => void openDetail(s.id));
      return card;
    }),
  );
}

export async function openDetail(id: string): Promise<void> {
  const [session, tasks] = await Promise.all([vd.getSession(id), vd.listTasks()]);
  if (!session) {
    await renderSessions();
    return;
  }
  detailId = id;
  $('sessions-list').classList.add('hidden');
  $('session-detail').classList.remove('hidden');
  $('meetings-head').classList.add('hidden');
  $<HTMLInputElement>('detail-title').value = session.title;
  $('detail-meta').textContent =
    `${new Date(session.startedAt).toLocaleString('de-DE')} · ${formatDuration(session.startedAt, session.endedAt)}`;
  $('detail-retry').classList.toggle(
    'hidden',
    !session.segments.some((s) => s.status === 'failed'),
  );
  setButtonContent(
    $<HTMLButtonElement>('detail-summarize'),
    'align-left',
    session.summary ? 'Zusammenfassung neu erstellen' : 'Zusammenfassung erstellen',
  );
  setButtonContent($<HTMLButtonElement>('detail-order'), 'arrow-right', 'Als Bestellung übernehmen');
  setButtonContent($<HTMLButtonElement>('detail-tasks'), 'check-square', 'Aufgaben erstellen');
  setButtonContent($<HTMLButtonElement>('detail-note'), 'notebook', 'Notiz erstellen');
  setButtonContent($<HTMLButtonElement>('detail-calendar'), 'calendar', 'Termine erkennen');
  $('detail-tasks').classList.toggle('hidden', !isViewEnabled('tasks'));
  $('detail-note').classList.toggle('hidden', !isViewEnabled('notes'));
  $('detail-order').classList.toggle('hidden', !isViewEnabled('order'));
  const { webhookEnabled } = await vd.getSettings();
  $('detail-webhook').classList.toggle('hidden', !webhookEnabled);
  renderInsights(session, tasks);
  const list = $('detail-list');
  const sessionTaskKeys = new Set(tasks.filter((t) => t.source?.sessionId === session.id).map((t) => taskKey(t.title)));
  list.replaceChildren(...session.segments.map((s) => segmentRow(s, { sessionId: session.id, sessionTitle: session.title }, sessionTaskKeys)));
}

const percent = (ratio: number) => `${Math.round(ratio * 100)} %`;

// Zusammenfassung, Gesprächsstatistik und Webhook-Status (aus call.md übernommene Auswertungen).
function renderInsights(session: Session, tasks: Task[]): void {
  const box = $('detail-insights');
  const parts: HTMLElement[] = [];

  if (session.summary || session.summaryError) {
    const summaryBlock = el('div', undefined, 'insight-block');
    if (session.summary) {
      const { overview, keyPoints, actionItems } = session.summary;
      summaryBlock.append(el('h3', 'Zusammenfassung'), el('p', overview));
      if (keyPoints.length) {
        summaryBlock.append(el('h3', 'Kernpunkte'));
        for (const kp of keyPoints) {
          const ul = el('ul');
          ul.append(...kp.points.map((p) => el('li', p)));
          summaryBlock.append(el('h4', kp.topic), ul);
        }
      }
      if (isViewEnabled('tasks')) {
        summaryBlock.append(
          ...actionItemsSection(session, tasks, () => {
            if (detailId) void openDetail(detailId);
          }),
        );
      } else if (actionItems.length) {
        const ul = el('ul');
        ul.append(...actionItems.map((a) => el('li', a)));
        summaryBlock.append(el('h3', 'To-dos'), ul);
      }
    } else if (session.summaryError) {
      summaryBlock.append(
        el('p', `Zusammenfassung fehlgeschlagen: ${session.summaryError}`, 'error'),
      );
    }
    parts.push(summaryBlock);
  }

  const m = computeMetrics(session.segments);
  if (m.wordCount.me + m.wordCount.them > 0) {
    const metricsCard = el('div', undefined, 'metrics-card');

    const talkHeader = el('div', undefined, 'talk-header');
    talkHeader.append(
      el('span', `Ich ${percent(m.talkRatio.me)}`),
      el('span', `Teilnehmer ${percent(m.talkRatio.them)}`),
    );

    const talkBar = el('div', undefined, 'talk-bar');
    const segMe = el('div', undefined, 'talk-seg mic');
    segMe.style.flexGrow = String(Math.max(0.02, m.talkRatio.me));
    const segThem = el('div', undefined, 'talk-seg system');
    segThem.style.flexGrow = String(Math.max(0.02, m.talkRatio.them));
    talkBar.append(segMe, segThem);

    const statStrip = el('div', undefined, 'stat-strip');
    const statsData: [string, string][] = [
      ['Sprechzeit', `${m.talkSeconds.me} s / ${m.talkSeconds.them} s`],
      ['Wörter', `${m.wordCount.me} / ${m.wordCount.them}`],
      ['Tempo', `${m.paceWpm.me} / ${m.paceWpm.them} W/min`],
      ['Fragen', `${m.questionsAsked.me} / ${m.questionsAsked.them}`],
      ['Längster Monolog', `${m.longestMonologueSeconds.me} s / ${m.longestMonologueSeconds.them} s`],
    ];
    for (const [label, vals] of statsData) {
      const cell = el('div', undefined, 'stat-cell');
      cell.append(el('div', label, 'stat-label'), el('div', vals, 'stat-values'));
      statStrip.append(cell);
    }

    metricsCard.append(el('h3', 'Gesprächsstatistik'), talkHeader, talkBar, statStrip);
    parts.push(metricsCard);
  }

  if (session.webhook) {
    const w = session.webhook;
    parts.push(
      el(
        'p',
        w.ok
          ? `n8n: gesendet ${formatClock(w.sentAt)} (HTTP ${w.status})`
          : `n8n: Senden fehlgeschlagen ${formatClock(w.sentAt)} – ${w.error}`,
        w.ok ? 'muted' : 'error',
      ),
    );
  }
  box.replaceChildren(...parts);
}

vd.onSessionUpdated(({ sessionId }) => {
  if ($('view-meetings').classList.contains('hidden')) return;
  if (detailId === sessionId) void openDetail(sessionId);
  else if (detailId === null) void renderSessions();
});

$('detail-summarize').addEventListener('click', async () => {
  if (!detailId) return;
  const btn = $<HTMLButtonElement>('detail-summarize');
  btn.disabled = true;
  setButtonContent(btn, 'align-left', 'Erstelle Zusammenfassung…');
  try {
    await vd.summarizeSession(detailId);
  } catch (e) {
    showBanner(errorMessage(e), 'error');
  } finally {
    btn.disabled = false;
    if (detailId) await openDetail(detailId);
  }
});

function sessionTranscriptText(session: Session | null): string {
  if (!session) return '';
  return session.segments
    .filter((s) => s.status === 'ok' && s.text.trim())
    .map((s) => `${SPEAKER_LABEL[s.channel]}: ${s.text.trim()}`)
    .join('\n');
}

$('detail-tasks').addEventListener('click', async () => {
  if (!detailId) return;
  const session = await vd.getSession(detailId);
  if (!session) return;
  const text = sessionTranscriptText(session);
  if (!text) {
    showBanner('Dieses Meeting hat noch kein Transkript', 'info');
    return;
  }
  const btn = $<HTMLButtonElement>('detail-tasks');
  btn.disabled = true;
  setButtonContent(btn, 'check-square', 'Erstelle Aufgaben…');
  try {
    const added = await createTasksFromMeeting(session, text);
    if (added > 0 && detailId) await openDetail(detailId);
  } catch (e) {
    showBanner(errorMessage(e), 'error');
  } finally {
    btn.disabled = false;
    setButtonContent(btn, 'check-square', 'Aufgaben erstellen');
  }
});

$('detail-note').addEventListener('click', async () => {
  if (!detailId) return;
  const session = await vd.getSession(detailId);
  if (!session) return;
  if (!sessionTranscriptText(session) && !session.summary) {
    showBanner('Dieses Meeting hat noch kein Transkript', 'info');
    return;
  }
  const btn = $<HTMLButtonElement>('detail-note');
  btn.disabled = true;
  try {
    await createNoteFromMeeting(sessionToNoteText(session), true);
    showView('notes');
    showBanner('Notiz aus Meeting erstellt', 'success');
  } catch (e) {
    showBanner(errorMessage(e), 'error');
  } finally {
    btn.disabled = false;
  }
});

$('detail-calendar').addEventListener('click', async () => {
  if (!detailId) return;
  const session = await vd.getSession(detailId);
  if (!session) return;
  const text = sessionTranscriptText(session);
  if (!text) {
    showBanner('Dieses Meeting hat noch kein Transkript', 'info');
    return;
  }
  const btn = $<HTMLButtonElement>('detail-calendar');
  btn.disabled = true;
  setButtonContent(btn, 'calendar', 'Suche Termine…');
  try {
    await openCalendarFromMeeting(text, session.startedAt, session.title);
  } catch (e) {
    showBanner(errorMessage(e), 'error');
  } finally {
    btn.disabled = false;
    setButtonContent(btn, 'calendar', 'Termine erkennen');
  }
});

// Meeting-Transkript → Bestelldaten (z. B. telefonische Bestellung als Meeting aufgenommen).
$('detail-order').addEventListener('click', async () => {
  if (!detailId) return;
  const session = await vd.getSession(detailId);
  const text = sessionTranscriptText(session);
  if (!text) {
    showBanner('Dieses Meeting hat noch kein Transkript', 'info');
    return;
  }
  const btn = $<HTMLButtonElement>('detail-order');
  btn.disabled = true;
  setButtonContent(btn, 'arrow-right', 'Extrahiere Bestelldaten…');
  try {
    await openOrderFromText(text);
  } catch (e) {
    showBanner(errorMessage(e), 'error');
  } finally {
    btn.disabled = false;
    setButtonContent(btn, 'arrow-right', 'Als Bestellung übernehmen');
  }
});

$('detail-webhook').addEventListener('click', async () => {
  if (!detailId) return;
  try {
    const r = await vd.sendSessionWebhook(detailId);
    showBanner(
      r.ok ? `An n8n gesendet (HTTP ${r.status})` : `n8n: ${r.error}`,
      r.ok ? 'success' : 'error',
    );
  } catch (e) {
    showBanner(errorMessage(e), 'error');
  }
});

$('detail-share').addEventListener('click', async () => {
  if (!detailId) return;
  const [session, allTasks, currentSettings] = await Promise.all([
    vd.getSession(detailId),
    vd.listTasks(),
    vd.getSettings(),
  ]);
  if (!session) return;
  settings = currentSettings;
  const doneKeys = new Set(
    allTasks
      .filter((t) => t.status === 'done' && t.source?.sessionId === session.id)
      .map((t) => taskKey(t.title)),
  );
  openShareModal(session, currentSettings, doneKeys, () => {
    showView('settings');
    window.setTimeout(() => $<HTMLInputElement>('slack-webhook-url').focus(), 60);
  });
});

$('detail-back').addEventListener('click', () => void renderSessions());
$<HTMLInputElement>('detail-title').addEventListener('change', async (e) => {
  if (detailId) await vd.renameSession(detailId, (e.target as HTMLInputElement).value);
});
$('detail-copy').addEventListener('click', async () => {
  if (!detailId) return;
  await vd.copySession(detailId);
  showBanner('Transkript in die Zwischenablage kopiert', 'success');
});
$('detail-export').addEventListener('click', async () => {
  if (!detailId) return;
  try {
    if (await vd.exportSession(detailId)) showBanner('Markdown-Datei gespeichert', 'success');
  } catch (e) {
    showBanner(errorMessage(e), 'error');
  }
});
$('detail-retry').addEventListener('click', async () => {
  if (!detailId) return;
  await vd.retryFailed(detailId);
  showBanner('Fehlgeschlagene Abschnitte werden erneut transkribiert', 'info');
});
$('detail-delete').addEventListener('click', async () => {
  if (!detailId || !confirm('Dieses Meeting endgültig löschen?')) return;
  await vd.deleteSession(detailId);
  if (liveSessionId === detailId) {
    liveSessionId = null;
    liveList.replaceChildren();
  }
  await renderSessions();
});

// Statische Button-Icons initialisieren
setButtonContent($<HTMLButtonElement>('detail-back'), 'arrow-left', 'Meetings');
setButtonContent($<HTMLButtonElement>('detail-share'), 'share', 'Teilen & Export');
setButtonContent($<HTMLButtonElement>('detail-copy'), 'copy', 'Kopieren');
setButtonContent($<HTMLButtonElement>('detail-export'), 'download', 'Markdown');
setButtonContent($<HTMLButtonElement>('detail-retry'), 'rotate-ccw', 'Erneut transkribieren');
setButtonContent($<HTMLButtonElement>('detail-summarize'), 'align-left', 'Zusammenfassung erstellen');
setButtonContent($<HTMLButtonElement>('detail-tasks'), 'check-square', 'Aufgaben erstellen');
setButtonContent($<HTMLButtonElement>('detail-note'), 'notebook', 'Notiz erstellen');
setButtonContent($<HTMLButtonElement>('detail-calendar'), 'calendar', 'Termine erkennen');
setButtonContent($<HTMLButtonElement>('detail-webhook'), 'send', 'An n8n senden');
setButtonContent($<HTMLButtonElement>('detail-order'), 'arrow-right', 'Als Bestellung übernehmen');
setButtonContent($<HTMLButtonElement>('detail-delete'), 'trash', 'Löschen');

// ---------- Einstellungen ----------
let settings: Settings;
let downloading: LocalModel | null = null;

async function renderModelState(): Promise<void> {
  const model = $<HTMLSelectElement>('local-model').value as LocalModel;
  const status = await vd.modelStatus();
  const btn = $<HTMLButtonElement>('model-download');
  if (downloading === model) return; // Fortschritt kommt per Event
  $('model-state').textContent = status[model] ? 'heruntergeladen' : 'nicht heruntergeladen';
  btn.classList.toggle('hidden', status[model]);
  btn.disabled = downloading !== null;

  const isLocal =
    document.querySelector<HTMLInputElement>('input[name="engine"]:checked')?.value !== 'openai';
  const whisperHintBox = $('whisper-setup-hint');
  if (isLocal && !status[model] && downloading === null) {
    whisperHintBox.classList.remove('hidden');
    const title = el('div', 'Lokales Whisper-Modell noch nicht geladen', 'setup-hint-title');
    const text = el(
      'div',
      'Die Whisper-Engine (whisper.cpp Metal) ist bereits in VoiceData eingebaut – lade einmalig das Sprachmodell herunter, um komplett offline zu transkribieren.',
      'setup-hint-text',
    );
    const actionsRow = el('div', undefined, 'setup-hint-actions');
    const primaryBtn = button(
      'Whisper-Modell jetzt herunterladen',
      () => $<HTMLButtonElement>('model-download').click(),
      'primary',
    );
    setButtonContent(primaryBtn, 'download', 'Whisper-Modell jetzt herunterladen');

    const infoBtn = button(
      'whisper.cpp Info',
      () => void vd.openExternal('https://github.com/ggml-org/whisper.cpp'),
    );
    setButtonContent(infoBtn, 'external-link', 'whisper.cpp Info');

    actionsRow.append(primaryBtn, infoBtn);
    whisperHintBox.replaceChildren(title, text, actionsRow);
  } else {
    whisperHintBox.classList.add('hidden');
    whisperHintBox.replaceChildren();
  }
}

async function loadSettingsForm(): Promise<void> {
  settings = await vd.getSettings();
  applyTheme(settings.theme);
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="engine"]')) {
    r.checked = r.value === settings.engine;
  }
  $<HTMLSelectElement>('local-model').value = settings.localModel;
  $<HTMLSelectElement>('language').value = settings.language;
  $<HTMLInputElement>('capture-mic').checked = settings.captureMic;
  $<HTMLInputElement>('capture-system').checked = settings.captureSystem;
  $<HTMLInputElement>('auto-summary').checked = settings.autoSummary;
  $<HTMLInputElement>('webhook-enabled').checked = settings.webhookEnabled;
  $<HTMLInputElement>('webhook-url').value = settings.webhookUrl;
  $<HTMLInputElement>('slack-webhook-url').value = settings.slackWebhookUrl ?? '';
  $<HTMLInputElement>('teams-webhook-url').value = settings.teamsWebhookUrl ?? '';
  await Promise.all([renderModelState(), loadCredsForm(settings)]);
  applyNavVisibility(settings.hiddenViews ?? []);
}

for (const box of document.querySelectorAll<HTMLInputElement>('input[data-nav-view]')) {
  box.addEventListener('change', async () => {
    const nextHidden = collectHiddenViewsFromDom();
    if (nextHidden.length >= TOGGLEABLE_VIEWS.length) {
      box.checked = true;
      showBanner('Mindestens ein Bereich muss aktiviert bleiben', 'info');
      return;
    }
    applyNavVisibility(nextHidden);
    settings = await vd.saveSettings({ hiddenViews: nextHidden });
  });
}

$('local-model').addEventListener('change', () => void renderModelState());
for (const r of document.querySelectorAll<HTMLInputElement>('input[name="engine"]')) {
  r.addEventListener('change', () => void renderModelState());
}

$('model-download').addEventListener('click', async () => {
  const model = $<HTMLSelectElement>('local-model').value as LocalModel;
  downloading = model;
  $<HTMLButtonElement>('model-download').disabled = true;
  $('model-state').textContent = 'Download startet…';
  try {
    await vd.downloadModel(model);
  } catch (e) {
    showBanner(errorMessage(e));
  } finally {
    downloading = null;
    await renderModelState();
  }
});

vd.onModelProgress(({ model, received, total }) => {
  if (model !== $<HTMLSelectElement>('local-model').value) return;
  $('model-state').textContent = `Download: ${Math.floor((received / total) * 100)} %`;
});

$('settings-save').addEventListener('click', async () => {
  const engine = document.querySelector<HTMLInputElement>('input[name="engine"]:checked')?.value as
    | EngineId
    | undefined;
  const theme =
    (document.querySelector<HTMLInputElement>('input[name="theme"]:checked')?.value as
      | ThemeMode
      | undefined) ?? settings.theme;
  const captureMic = $<HTMLInputElement>('capture-mic').checked;
  const captureSystem = $<HTMLInputElement>('capture-system').checked;
  const sourcesChanged =
    captureMic !== settings.captureMic || captureSystem !== settings.captureSystem;
  try {
    settings = await vd.saveSettings({
      engine: engine ?? settings.engine,
      theme,
      hiddenViews: collectHiddenViewsFromDom(),
      localModel: $<HTMLSelectElement>('local-model').value as LocalModel,
      language: $<HTMLSelectElement>('language').value as Language,
      captureMic,
      captureSystem,
      ...collectAiSettings(),
      autoSummary: $<HTMLInputElement>('auto-summary').checked,
      webhookEnabled: $<HTMLInputElement>('webhook-enabled').checked,
      webhookUrl: $<HTMLInputElement>('webhook-url').value.trim(),
      slackWebhookUrl: $<HTMLInputElement>('slack-webhook-url').value.trim(),
      teamsWebhookUrl: $<HTMLInputElement>('teams-webhook-url').value.trim(),
    });
    // Zugangsdaten mitspeichern (wie „Alles speichern“ in der Mobil-App).
    await vd.saveCreds(collectCreds());
    // Quellen-Änderung während laufender Aufnahme sofort anwenden.
    if (captureEnabled && sourcesChanged) {
      await vd.setCapture(false);
      await vd.setCapture(true);
    }
    await loadSettingsForm();
    showBanner('Einstellungen gespeichert', 'success');
  } catch (e) {
    showBanner(errorMessage(e), 'error');
  }
});

$('webhook-test').addEventListener('click', async () => {
  const url = $<HTMLInputElement>('webhook-url').value.trim();
  if (!url) {
    showBanner('Bitte zuerst eine Webhook-URL eintragen', 'info');
    return;
  }
  try {
    const r = await vd.testWebhook(url);
    showBanner(
      r.ok ? `Webhook erreichbar (HTTP ${r.status})` : `Webhook-Test fehlgeschlagen: ${r.error}`,
      r.ok ? 'success' : 'error',
    );
  } catch (e) {
    showBanner(errorMessage(e), 'error');
  }
});

$('slack-webhook-test').addEventListener('click', async () => {
  const url = $<HTMLInputElement>('slack-webhook-url').value.trim();
  if (!url) {
    showBanner('Bitte zuerst eine Slack-Webhook-URL eintragen', 'info');
    return;
  }
  try {
    const r = await vd.testShareWebhook('slack', url);
    showBanner(
      r.ok ? 'Testnachricht an Slack gesendet' : `Slack-Test fehlgeschlagen: ${r.error}`,
      r.ok ? 'success' : 'error',
    );
  } catch (e) {
    showBanner(errorMessage(e), 'error');
  }
});

$('teams-webhook-test').addEventListener('click', async () => {
  const url = $<HTMLInputElement>('teams-webhook-url').value.trim();
  if (!url) {
    showBanner('Bitte zuerst eine Teams-Webhook-URL eintragen', 'info');
    return;
  }
  try {
    const r = await vd.testShareWebhook('teams', url);
    showBanner(
      r.ok ? 'Testnachricht an Microsoft Teams gesendet' : `Teams-Test fehlgeschlagen: ${r.error}`,
      r.ok ? 'success' : 'error',
    );
  } catch (e) {
    showBanner(errorMessage(e), 'error');
  }
});

// ---------- Start ----------
async function init(): Promise<void> {
  settings = await vd.getSettings();
  applyTheme(settings.theme);
  applyNavVisibility(settings.hiddenViews ?? []);
  if (settings.engine === 'local') {
    const mStatus = await vd.modelStatus();
    if (!mStatus[settings.localModel]) {
      showBanner(
        `Lokales Whisper-Modell „${settings.localModel}“ ist noch nicht heruntergeladen.`,
        'info',
        {
          label: 'Jetzt in der App laden',
          onClick: () => {
            showView('settings');
            window.setTimeout(() => $<HTMLButtonElement>('model-download').click(), 80);
          },
        },
      );
    }
  }
  // Laufendes Meeting (z. B. nach Fenster-Neuladen) im Live-Bereich anzeigen.
  const open = (await vd.listSessions()).find((s) => s.endedAt === null);
  if (open) {
    const session = await vd.getSession(open.id);
    if (session) for (const seg of session.segments) showLiveSegment(session.id, seg);
  }
  renderCaptureStatus();
}

init().catch((e) => showBanner(errorMessage(e), 'error'));