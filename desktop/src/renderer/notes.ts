// Notizen: Liste links, Editor rechts. Text eintippen oder einsprechen; speichert automatisch.
// Die erste Zeile dient als Titel. Eine neue Notiz wird erst mit dem ersten Text angelegt.
// E-Mail scannen bzw. .eml/Bild hierher ziehen legt eine neue Notiz an (Betreff als Titel).
import type { ImportedText } from '../shared/importText';
import { noteToMarkdown } from '../shared/exports';
import type { Note } from '../shared/types';
import { Dictation } from './dictation';
import { $, el, errorMessage, showBanner, vd } from './dom';
import { setButtonContent } from './icons';
import { enableImportDrop, scanDialog } from './import';

const DATE = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' });
const SAVE_DELAY_MS = 600;

const textEl = $<HTMLTextAreaElement>('note-text');
const searchEl = $<HTMLInputElement>('notes-search');
const statusEl = $('note-status');

let currentId: string | null = null; // null = neue, noch nicht gespeicherte Notiz
let saveTimer: number | undefined;
// Speichervorgänge nacheinander, damit eine neue Notiz nicht doppelt angelegt wird.
let saving: Promise<void> = Promise.resolve();

// Diktat wird als neue Zeile an die geöffnete Notiz angehängt.
const dictation = new Dictation(
  () => $<HTMLButtonElement>('note-mic'),
  (text) => {
    const current = textEl.value.trimEnd();
    textEl.value = current ? `${current}\n${text}` : text;
    textEl.focus();
    void save();
  },
);

function save(): Promise<void> {
  clearTimeout(saveTimer);
  saving = saving.then(async () => {
    const text = textEl.value;
    try {
      if (currentId) await vd.updateNote(currentId, text);
      else if (text.trim()) currentId = (await vd.createNote(text)).id;
      else return;
      statusEl.textContent = 'Gespeichert';
    } catch (e) {
      showBanner(errorMessage(e));
    }
    await renderList();
  });
  return saving;
}

async function open(note: Note | null): Promise<void> {
  await save();
  currentId = note?.id ?? null;
  textEl.value = note?.text ?? '';
  statusEl.textContent = '';
  await renderList();
  textEl.focus();
}

async function renderList(): Promise<Note[]> {
  const notes = await vd.listNotes();
  const query = searchEl.value.trim().toLowerCase();
  const shown = query ? notes.filter((n) => n.text.toLowerCase().includes(query)) : notes;
  const list = $('notes-list');
  if (!shown.length) {
    list.replaceChildren(el('p', query ? 'Keine Treffer' : 'Noch keine Notizen', 'muted'));
    return notes;
  }
  list.replaceChildren(
    ...shown.map((note) => {
      const item = el('div', undefined, note.id === currentId ? 'note-item active' : 'note-item');
      const title = note.text.split('\n').find((line) => line.trim()) ?? '';
      item.append(
        el('div', title.trim() || 'Leere Notiz', 'title'),
        el('div', DATE.format(note.updatedAt), 'muted'),
      );
      item.tabIndex = 0;
      item.setAttribute('role', 'button');
      item.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          void open(note);
        }
      });
      item.addEventListener('click', () => void open(note));
      return item;
    }),
  );
  return notes;
}

// Beim Öffnen des Tabs: Liste laden und ohne offene Notiz die zuletzt bearbeitete zeigen.
export async function renderNotes(): Promise<void> {
  const notes = await renderList();
  if (currentId === null && !textEl.value && notes.length) await open(notes[0]);
  dictation.update();
}

export function initNotes(): void {
  textEl.addEventListener('input', () => {
    statusEl.textContent = 'Nicht gespeichert…';
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => void save(), SAVE_DELAY_MS);
  });
  textEl.addEventListener('blur', () => void save());
  searchEl.addEventListener('input', () => void renderList());
  setButtonContent($<HTMLButtonElement>('note-new'), 'plus', 'Neue Notiz');
  setButtonContent($<HTMLButtonElement>('note-scan'), 'scan', 'E-Mail scannen');
  setButtonContent($<HTMLButtonElement>('note-delete'), 'trash', 'Löschen');
  setButtonContent($<HTMLButtonElement>('note-copy'), 'copy', 'Kopieren');
  setButtonContent($<HTMLButtonElement>('note-export'), 'download', 'Markdown');
  $('note-new').addEventListener('click', () => void open(null));
  $('note-mic').addEventListener('click', () => void dictation.toggle());
  $('note-scan').addEventListener('click', async () => {
    const text = await scanDialog();
    if (text !== null) await importNotes([{ text }]);
  });
  $('note-copy').addEventListener('click', async () => {
    if (!textEl.value.trim()) {
      showBanner('Notiz ist leer', 'info');
      return;
    }
    await vd.copyText(textEl.value);
    showBanner('Notiz in die Zwischenablage kopiert', 'success');
  });
  $('note-export').addEventListener('click', async () => {
    if (!textEl.value.trim()) {
      showBanner('Notiz ist leer', 'info');
      return;
    }
    await save();
    const { filename, content } = noteToMarkdown(textEl.value);
    try {
      if (await vd.saveTextFile(filename, content)) {
        showBanner('Markdown-Datei gespeichert', 'success');
      }
    } catch (e) {
      showBanner(errorMessage(e), 'error');
    }
  });
  enableImportDrop($('view-notes'), importNotes);
  $('note-delete').addEventListener('click', async () => {
    if (currentId === null) {
      textEl.value = '';
      return;
    }
    if (!confirm('Diese Notiz endgültig löschen?')) return;
    clearTimeout(saveTimer);
    await saving;
    await vd.deleteNote(currentId);
    currentId = null;
    textEl.value = '';
    statusEl.textContent = '';
    await renderList();
  });
}

export async function createNoteFromMeeting(text: string, openEditor = true): Promise<void> {
  const trimmed = text.trim();
  if (!trimmed) {
    showBanner('Dieses Meeting hat noch keinen Inhalt für eine Notiz', 'info');
    return;
  }
  await save();
  const created = await vd.createNote(trimmed);
  if (openEditor) {
    currentId = created.id;
    textEl.value = created.text;
    statusEl.textContent = 'Gespeichert';
    await renderList();
    textEl.focus();
  } else {
    await renderList();
  }
}

// Je E-Mail eine neue Notiz (Betreff als Titel); die zuletzt angelegte bleibt geöffnet.
async function importNotes(imports: ImportedText[]): Promise<void> {
  if (!imports.some((imp) => imp.text.trim())) {
    showBanner('Kein Text erkannt');
    return;
  }
  for (const imp of imports) {
    if (!imp.text.trim()) continue;
    await open(null);
    textEl.value = imp.title ? `${imp.title}\n\n${imp.text}` : imp.text;
    await save();
  }
  if (imports.length > 1) showBanner(`${imports.length} Notizen angelegt.`, 'info');
}
