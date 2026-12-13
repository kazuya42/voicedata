// Import für Bestellung, Notizen und Aufgaben: E-Mail scannen (mehrere Ausschnitte für lange
// E-Mails), Text einfügen und Drag & Drop von .eml-Dateien, Bildern oder markiertem Text.
import PostalMime from 'postal-mime';
import type { ImportedText } from '../shared/importText';
import { emailToText, joinScanParts } from '../shared/importText';
import type { ScanPart } from '../shared/types';
import { button, el, errorMessage, hideBanner, showBanner, vd } from './dom';

// Außerhalb der Ablageflächen fallengelassene Dateien nicht öffnen (Electron würde sonst navigieren).
for (const type of ['dragover', 'drop'] as const) {
  window.addEventListener(type, (e) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  });
}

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
  const add = button('+ Ausschnitt', () => void capture());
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
        caption.append(
          button(
            '×',
            () => {
              parts.splice(i, 1);
              render();
            },
            'link danger',
          ),
        );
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
        if (!part.lines.length) showBanner('In diesem Ausschnitt wurde kein Text erkannt.', 'info');
      } else if (!parts.length) {
        dialog.close(); // erste Auswahl mit Esc abgebrochen
        return;
      }
    } catch (e) {
      showBanner(errorMessage(e));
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
async function readDrop(files: File[], plain: string): Promise<ImportedText[]> {
  if (!files.length) {
    if (/^(message|file|x-apple[\w-]*):/i.test(plain)) {
      throw new Error(
        'E-Mails aus Apple Mail bitte zuerst als .eml sichern (in den Finder ziehen oder Ablage › Sichern unter …) und die Dateien hierher ziehen.',
      );
    }
    return [{ text: plain }];
  }
  const emails = files.filter((f) => /\.eml$/i.test(f.name) || f.type === 'message/rfc822');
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
  const accepts = (e: DragEvent) => {
    const types = e.dataTransfer?.types ?? [];
    if (ignore()) return false;
    if (types.includes('Files')) return true;
    const inTextField =
      e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement;
    return types.includes('text/plain') && !inTextField;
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
    try {
      const imports = await readDrop(files, plain);
      if (!imports.length) throw new Error('Kein Text erkannt.');
      await onImport(imports);
    } catch (err) {
      showBanner(errorMessage(err));
    }
  });
}
