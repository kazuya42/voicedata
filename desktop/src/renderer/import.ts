// Import für Bestellung, Notizen und Aufgaben: E-Mail scannen (mehrere Ausschnitte für lange
// E-Mails), Text einfügen und Drag & Drop von .eml-Dateien, Bildern oder markiertem Text.
import PostalMime from 'postal-mime';
import type { ImportedText } from '../shared/importText';
import { emailToText, htmlToText, joinScanParts, looksLikeRfc822 } from '../shared/importText';
import type { NativeDropEvent, ScanPart } from '../shared/types';
import type { View } from './dom';
import { $, button, el, errorMessage, hideBanner, showBanner, vd } from './dom';
import { icon, setButtonContent } from './icons';

const dropHandlers = new Map<string, (imports: ImportedText[]) => void | Promise<void>>();
let navigateView: ((view: View) => void) | null = null;

let viewEnabledCheck: (view: View) => boolean = () => true;

export function setImportNavigator(
  nav: (view: View) => void,
  isEnabled: (view: View) => boolean = () => true,
): void {
  navigateView = nav;
  viewEnabledCheck = isEnabled;
}

export function chooseTargetModal(): Promise<'view-order' | 'view-tasks' | 'view-notes' | null> {
  const candidates: Array<{ id: 'view-order' | 'view-tasks' | 'view-notes'; view: View; label: string }> = [
    { id: 'view-order', view: 'order', label: 'Bestellung' },
    { id: 'view-tasks', view: 'tasks', label: 'Aufgaben' },
    { id: 'view-notes', view: 'notes', label: 'Notiz' },
  ];
  const available = candidates.filter((c) => viewEnabledCheck(c.view));
  if (available.length === 0) {
    showBanner('Für E-Mail-Import ist aktuell kein Zielbereich (Bestellung, Aufgaben, Notizen) aktiviert', 'info');
    return Promise.resolve(null);
  }
  if (available.length === 1) {
    return Promise.resolve(available[0].id);
  }
  const { promise, resolve } = Promise.withResolvers<'view-order' | 'view-tasks' | 'view-notes' | null>();
  const { dialog, body, actions } = modal('E-Mail übernehmen');
  body.append(el('p', 'Zielbereich für die gezogene E-Mail wählen', 'muted'));
  available.forEach((c, idx) => {
    actions.append(
      button(
        c.label,
        () => {
          resolve(c.id);
          dialog.close();
        },
        idx === 0 ? 'primary' : undefined,
      ),
    );
  });
  actions.append(button('Abbrechen', () => dialog.close()));
  dialog.addEventListener('close', () => resolve(null));
  return promise;
}

async function parseNativeDrop(payload: NativeDropEvent): Promise<ImportedText[]> {
  const emails: { name: string; bytes: Uint8Array }[] = [];
  const images: { name: string; bytes: Uint8Array }[] = [];
  const texts: { name: string; bytes: Uint8Array }[] = [];

  for (const f of payload.files) {
    if (/\.eml$/i.test(f.name) || looksLikeRfc822(f.bytes)) {
      emails.push(f);
    } else if (/\.(png|jpe?g|webp|heic|tiff?|gif|bmp)$/i.test(f.name)) {
      images.push(f);
    } else if (/\.(txt|md)$/i.test(f.name)) {
      texts.push(f);
    }
  }

  const imports: ImportedText[] = [];
  for (const file of emails) {
    imports.push(emailToText(await PostalMime.parse(file.bytes)));
  }
  for (const file of texts) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(file.bytes);
    imports.push({ text });
  }
  if (images.length) {
    showBanner('Lese Text aus Bild…', 'progress');
    const parts: string[][] = [];
    for (const file of images) {
      const ext = file.name.split('.').pop() ?? 'png';
      parts.push(await vd.ocrImage(file.bytes, ext));
    }
    hideBanner();
    imports.push({ text: joinScanParts(parts) });
  }

  if (imports.length === 0) {
    if (payload.html?.trim()) {
      imports.push({ text: htmlToText(payload.html) });
    } else if (payload.text?.trim()) {
      imports.push({ text: payload.text.trim() });
    }
  }

  return imports.filter((imp) => imp.text.trim());
}

vd.onNativeDragState(({ active }) => {
  for (const v of document.querySelectorAll('.view')) {
    v.classList.remove('drop-active');
  }
  if (active) {
    document.querySelector('.view:not(.hidden)')?.classList.add('drop-active');
  }
});

vd.onNativeDrop(async (payload) => {
  for (const v of document.querySelectorAll('.view')) {
    v.classList.remove('drop-active');
  }
  const imports = await parseNativeDrop(payload);
  if (!imports.length) {
    showBanner(payload.error || 'Aus der gezogenen E-Mail konnte kein Text gelesen werden', 'error');
    return;
  }
  const tasksVisible = viewEnabledCheck('tasks') && !$('view-tasks').classList.contains('hidden');
  const notesVisible = viewEnabledCheck('notes') && !$('view-notes').classList.contains('hidden');
  const orderVisible =
    viewEnabledCheck('order') &&
    (!$('view-order').classList.contains('hidden') || !$('view-orders').classList.contains('hidden'));

  if (tasksVisible) {
    await dropHandlers.get('view-tasks')?.(imports);
  } else if (notesVisible) {
    await dropHandlers.get('view-notes')?.(imports);
  } else if (orderVisible) {
    await dropHandlers.get('view-order')?.(imports);
  } else {
    const picked = await chooseTargetModal();
    if (picked) {
      navigateView?.(picked.replace('view-', '') as View);
      await dropHandlers.get(picked)?.(imports);
    }
  }
});

// Modaler Dialog; Esc oder Abbrechen schließt ihn. Wird beim Schließen aus dem DOM entfernt.
function modal(title: string) {
  const dialog = el('dialog', undefined, 'modal');
  const body = el('div', undefined, 'modal-body');
  const actions = el('div', undefined, 'actions');
  dialog.append(el('h2', title), body, actions);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, body, actions };
}

// Bildschirmbereich(e) scannen → erkannter Text, oder null bei Abbruch. Startet sofort mit dem
// ersten Ausschnitt; bei langen E-Mails weiterscrollen und „+ Ausschnitt“ wählen.
export function scanDialog(): Promise<string | null> {
  const { promise, resolve } = Promise.withResolvers<string | null>();
  const parts: ScanPart[] = [];
  const { dialog, body, actions } = modal('E-Mail scannen');
  const strip = el('div', undefined, 'scan-parts');
  body.append(
    el(
      'p',
      'Bereich über der E-Mail aufziehen (Leertaste: ganzes Fenster, Esc: abbrechen). Ist die E-Mail länger, weiterscrollen und „+ Ausschnitt“ – doppelte Zeilen an den Übergängen werden entfernt.',
      'muted',
    ),
    strip,
  );
  const add = button('', () => void capture());
  setButtonContent(add, 'plus', 'Ausschnitt');
  const read = button(
    'Auslesen',
    () => {
      resolve(joinScanParts(parts.map((p) => p.lines)));
      dialog.close();
    },
    'primary',
  );
  actions.append(add, read, button('Abbrechen', () => dialog.close()));
  dialog.addEventListener('close', () => resolve(null)); // nach „Auslesen“ wirkungslos

  const render = () => {
    read.disabled = parts.length === 0;
    if (!parts.length) {
      strip.replaceChildren(el('p', 'Noch kein Ausschnitt.', 'muted'));
      return;
    }
    strip.replaceChildren(
      ...parts.map((part, i) => {
        const figure = el('figure', undefined, 'scan-part');
        const img = el('img');
        img.src = part.thumb;
        const caption = el('figcaption', `${i + 1} · ${part.lines.length} Zeilen `);
        const rm = button('', () => { parts.splice(i, 1); render(); }, 'icon-btn danger');
        rm.title = 'Entfernen';
        rm.append(icon('x'));
        caption.append(rm);
        figure.append(img, caption);
        return figure;
      }),
    );
  };

  async function capture(): Promise<void> {
    add.disabled = read.disabled = true;
    try {
      const part = await vd.scanCapture();
      if (part) {
        parts.push(part);
        if (!part.lines.length) showBanner('In diesem Ausschnitt wurde kein Text erkannt', 'info');
      } else if (!parts.length) {
        dialog.close(); // erste Auswahl mit Esc abgebrochen
        return;
      }
    } catch (e) {
      showBanner(errorMessage(e));
      if (!parts.length) {
        dialog.close();
        return;
      }
    }
    add.disabled = false;
    render();
  }

  render();
  void capture();
  return promise;
}

// Text einfügen (z. B. E-Mail aus Mail kopiert) → Text, oder null bei Abbruch.
export function textDialog(title: string, confirmLabel: string): Promise<string | null> {
  const { promise, resolve } = Promise.withResolvers<string | null>();
  const { dialog, body, actions } = modal(title);
  const area = el('textarea', undefined, 'modal-text');
  area.placeholder = 'E-Mail oder Text hier einfügen (⌘V) …';
  body.append(area);
  const ok = button(
    confirmLabel,
    () => {
      resolve(area.value.trim());
      dialog.close();
    },
    'primary',
  );
  ok.disabled = true;
  area.addEventListener('input', () => (ok.disabled = !area.value.trim()));
  actions.append(ok, button('Abbrechen', () => dialog.close()));
  dialog.addEventListener('close', () => resolve(null));
  area.focus();
  return promise;
}

// Auswahlliste in Gruppen (z. B. je E-Mail), alles vorausgewählt → gewählte Einträge, oder null.
export type ChoiceGroup = { heading?: string; items: string[] };
export function choiceDialog(
  title: string,
  groups: ChoiceGroup[],
  confirmLabel: string,
): Promise<string[] | null> {
  const { promise, resolve } = Promise.withResolvers<string[] | null>();
  const { dialog, body, actions } = modal(title);
  const entries: { box: HTMLInputElement; item: string }[] = [];
  for (const group of groups) {
    if (group.heading) body.append(el('h3', group.heading, 'choice-heading'));
    for (const item of group.items) {
      const label = el('label', undefined, 'check');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = true;
      label.append(box, item);
      body.append(label);
      entries.push({ box, item });
    }
  }
  const ok = button(
    confirmLabel,
    () => {
      resolve(entries.filter((e) => e.box.checked).map((e) => e.item));
      dialog.close();
    },
    'primary',
  );
  for (const { box } of entries) {
    box.addEventListener('change', () => (ok.disabled = !entries.some((e) => e.box.checked)));
  }
  actions.append(ok, button('Abbrechen', () => dialog.close()));
  dialog.addEventListener('close', () => resolve(null));
  return promise;
}

// Fallengelassene Dateien/Text → Importe. Jede .eml-Datei wird ein eigener Eintrag; mehrere
// Bilder gelten als Ausschnitte einer E-Mail (ein Eintrag, Überlappungen entfernt); markierter
// Text ist ein Eintrag. Leere Ergebnisse werden ausgelassen.
async function readDrop(files: File[], plain: string, html: string): Promise<ImportedText[]> {
  if (!files.length) {
    if (/^(message|file|x-apple[\w-]*):/i.test(plain)) {
      if (html.trim()) {
        return [{ text: htmlToText(html) }];
      }
      throw new Error(
        'E-Mails aus Apple Mail bitte zuerst als .eml sichern (in den Finder ziehen oder Ablage › Sichern unter …) und die Dateien hierher ziehen.',
      );
    }
    return [{ text: plain || htmlToText(html) }];
  }
  const emails: File[] = [];
  for (const f of files) {
    if (/\.eml$/i.test(f.name) || f.type === 'message/rfc822') {
      emails.push(f);
    } else {
      const headBuf = new Uint8Array(await f.slice(0, 1024).arrayBuffer());
      if (looksLikeRfc822(headBuf)) {
        emails.push(f);
      }
    }
  }
  const images = files.filter((f) => f.type.startsWith('image/'));
  if (!emails.length && !images.length) {
    throw new Error('Übernommen werden können .eml-Dateien, Bilder (Screenshots) oder Text.');
  }
  const imports: ImportedText[] = [];
  for (const file of emails) {
    imports.push(emailToText(await PostalMime.parse(await file.arrayBuffer())));
  }
  if (images.length) {
    showBanner('Lese Text aus Bild…', 'progress');
    const parts: string[][] = [];
    for (const file of images) {
      const ext = file.name.split('.').pop() ?? 'png';
      parts.push(await vd.ocrImage(new Uint8Array(await file.arrayBuffer()), ext));
    }
    hideBanner();
    imports.push({ text: joinScanParts(parts) });
  }
  return imports.filter((imp) => imp.text.trim());
}

// Ablagefläche für .eml-Dateien, Bilder und Text. ignore: interne Drags (z. B. Aufgabenkarten).
// Text, der in ein Eingabefeld gezogen wird, fügt der Browser wie gewohnt selbst ein.
export function enableImportDrop(
  target: HTMLElement,
  onImport: (imports: ImportedText[]) => void | Promise<void>,
  ignore: () => boolean = () => false,
): void {
  if (target.id) dropHandlers.set(target.id, onImport);
  const accepts = (e: DragEvent) => {
    const types = e.dataTransfer?.types ?? [];
    if (ignore()) return false;
    if (types.includes('Files')) return true;
    const inTextField =
      e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement;
    return (types.includes('text/plain') || (types.includes('text/html') && !inTextField)) && !inTextField;
  };
  target.addEventListener('dragover', (e) => {
    if (!accepts(e)) return;
    e.preventDefault();
    target.classList.add('drop-active');
  });
  target.addEventListener('dragleave', (e) => {
    if (!target.contains(e.relatedTarget as Node | null)) target.classList.remove('drop-active');
  });
  target.addEventListener('drop', async (e) => {
    target.classList.remove('drop-active');
    if (!accepts(e) || !e.dataTransfer) return;
    e.preventDefault();
    // DataTransfer ist nach dem Event-Handler nicht mehr lesbar – vor dem ersten await auslesen.
    const files = [...e.dataTransfer.files];
    const plain = e.dataTransfer.getData('text/plain').trim();
    const html = e.dataTransfer.getData('text/html').trim();
    try {
      const imports = await readDrop(files, plain, html);
      if (!imports.length) throw new Error('Kein Text erkannt.');
      await onImport(imports);
    } catch (err) {
      showBanner(errorMessage(err));
    }
  });
}
