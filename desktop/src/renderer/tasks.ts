// Aufgaben-Board (Neu / In Bearbeitung / Fertig) und Übernahme der To-dos aus Meetings.
// Aus E-Mails (Scan, eingefügter Text, .eml/Bild) schlägt die KI Aufgaben zur Auswahl vor.
import type { ImportedText } from '../shared/importText';
import { directTaskFromImport } from '../shared/importText';
import { tasksToMarkdown } from '../shared/exports';
import { DONE_RETENTION_MS, TASK_STATUS_LABEL, TASK_STATUSES, taskKey } from '../shared/tasks';
import type { Session, Task, TaskInput, TaskSource, TaskStatus } from '../shared/types';
import { Dictation } from './dictation';
import { $, button, el, errorMessage, hideBanner, showBanner, vd } from './dom';
import { icon, setButtonContent } from './icons';
import type { ChoiceGroup } from './import';
import { choiceDialog, enableImportDrop, scanDialog, textDialog } from './import';

const DATE = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
// Zeigt beim Ziehen die Einfügeposition in der Spalte an.
const marker = el('div', undefined, 'drop-marker');
let draggedId: string | null = null;
let openMeeting: (sessionId: string) => void = () => {};
// Eingabe für neue Aufgaben; überlebt das Neuzeichnen des Boards (z. B. nach Drag & Drop).
let draft = '';
// Diktat → Text ins Eingabefeld (zum Prüfen; Enter legt die Aufgabe an).
const dictation = new Dictation(
  () => document.querySelector<HTMLButtonElement>('#task-board .task-mic'),
  (text) => {
    draft = draft.trim() ? `${draft.trim()} ${text}` : text;
    const input = document.querySelector<HTMLInputElement>('#task-board .quick-add');
    if (!input) return;
    input.value = draft;
    input.focus();
  },
);

export function initTasks(onOpenMeeting: (sessionId: string) => void): void {
  openMeeting = onOpenMeeting;
  void refreshTaskCount();
  setButtonContent($<HTMLButtonElement>('tasks-scan'), 'scan', 'E-Mail scannen');
  setButtonContent($<HTMLButtonElement>('tasks-paste'), 'file-input', 'Aus Text');
  setButtonContent($<HTMLButtonElement>('tasks-copy'), 'copy', 'Kopieren');
  setButtonContent($<HTMLButtonElement>('tasks-export'), 'download', 'Markdown');
  $('tasks-scan').addEventListener('click', async () => {
    const text = await scanDialog();
    if (text !== null) await suggestTasks([{ text }]);
  });
  $('tasks-paste').addEventListener('click', async () => {
    const text = await textDialog('Aufgaben aus Text', 'Aufgaben vorschlagen');
    if (text !== null) await suggestTasks([{ text }]);
  });
  $('tasks-copy').addEventListener('click', async () => {
    const list = await vd.listTasks();
    if (!list.length) {
      showBanner('Noch keine Aufgaben zum Kopieren', 'info');
      return;
    }
    await vd.copyText(tasksToMarkdown(list));
    showBanner('Aufgaben in die Zwischenablage kopiert', 'success');
  });
  $('tasks-export').addEventListener('click', async () => {
    const list = await vd.listTasks();
    if (!list.length) {
      showBanner('Noch keine Aufgaben zum Exportieren', 'info');
      return;
    }
    const name = `aufgaben_${new Date().toISOString().slice(0, 10)}.md`;
    try {
      if (await vd.saveTextFile(name, tasksToMarkdown(list))) {
        showBanner('Aufgaben als Markdown gespeichert', 'success');
      }
    } catch (e) {
      showBanner(errorMessage(e), 'error');
    }
  });
  enableImportDrop($('view-tasks'), suggestTasks, () => draggedId !== null);
}

export async function addQuickTaskFromSegment(text: string, source?: TaskSource): Promise<boolean> {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const added = await vd.addTasks([trimmed], source);
  await refreshTaskCount();
  if (!$('view-tasks').classList.contains('hidden')) await renderBoard();
  showBanner(
    added.length ? 'Aufgabe ins Board übernommen' : 'Diese Aufgabe steht schon im Board',
    added.length ? 'success' : 'info',
  );
  return added.length > 0;
}

export async function createTasksFromMeeting(
  session: Session,
  transcriptText: string,
): Promise<number> {
  const trimmed = transcriptText.trim();
  if (!trimmed) {
    showBanner('Dieses Meeting hat noch kein Transkript', 'info');
    return 0;
  }
  const source: TaskSource = { sessionId: session.id, sessionTitle: session.title };

  const createFallback = async (): Promise<number> => {
    const item = directTaskFromImport({ title: session.title, text: trimmed });
    if (!item.title) return 0;
    const added = await vd.addTasks([item], source);
    await refreshTaskCount();
    showBanner(
      added.length ? 'Aufgabe aus Meeting angelegt' : 'Diese Aufgabe steht schon im Board',
      added.length ? 'success' : 'info',
    );
    return added.length;
  };

  if (!(await vd.aiConfigured())) {
    return createFallback();
  }

  showBanner('KI sucht Aufgaben im Meeting-Transkript…', 'progress');
  let items: string[] = [];
  let aiError: string | null = null;
  try {
    items = await vd.tasksFromText(trimmed);
  } catch (e) {
    aiError = errorMessage(e);
  }
  hideBanner();

  if (!items.length) {
    const count = await createFallback();
    if (aiError) {
      showBanner(`Aufgabe direkt angelegt (KI nicht verfügbar: ${aiError})`, 'info');
    }
    return count;
  }

  const chosen = await choiceDialog(
    'Aufgaben aus Meeting übernehmen',
    [{ heading: session.title, items }],
    'Ins Board übernehmen',
  );
  if (!chosen?.length) return 0;
  const inputs: TaskInput[] = chosen.map((title) => ({ title, details: trimmed }));
  const added = await vd.addTasks(inputs, source);
  await refreshTaskCount();
  showBanner(
    !added.length
      ? 'Ausgewählte Aufgaben stehen schon im Board'
      : added.length === 1
        ? '1 Aufgabe ins Board übernommen'
        : `${added.length} Aufgaben ins Board übernommen`,
    added.length ? 'success' : 'info',
  );
  return added.length;
}

// Texte (je E-Mail einer) → KI-Vorschläge pro E-Mail → eine Auswahl, nach E-Mail gruppiert →
// Spalte „Neu“. Nur ein Vorschlag gleichzeitig (lokale Modelle brauchen teils über eine Minute).
let suggesting = false;
async function suggestTasks(imports: ImportedText[]): Promise<void> {
  if (suggesting) {
    showBanner('Die KI sucht noch Aufgaben im vorherigen Text – bitte kurz warten', 'info');
    return;
  }
  const texts = imports.filter((imp) => imp.text.trim());
  if (!texts.length) {
    showBanner('Kein Text erkannt');
    return;
  }

  const createDirectly = async () => {
    const items = texts.map(directTaskFromImport).filter((t) => t.title);
    if (!items.length) {
      showBanner('Kein Text erkannt');
      return;
    }
    const added = await vd.addTasks(items);
    await renderBoard();
    showBanner(
      !added.length
        ? 'Diese Aufgabe steht schon im Board'
        : added.length === 1
          ? 'Aufgabe angelegt'
          : `${added.length} Aufgaben angelegt`,
      added.length ? 'success' : 'info',
    );
  };

  if (!(await vd.aiConfigured())) {
    await createDirectly();
    return;
  }

  suggesting = true;
  const groups: ChoiceGroup[] = [];
  const detailsByItem = new Map<string, string>();
  const failed: string[] = [];
  try {
    for (const [i, imp] of texts.entries()) {
      showBanner(
        texts.length > 1
          ? `KI sucht Aufgaben (E-Mail ${i + 1} von ${texts.length})…`
          : 'KI sucht Aufgaben im Text…',
        'progress',
      );
      const heading = texts.length > 1 ? (imp.title ?? `E-Mail ${i + 1}`) : undefined;
      try {
        const items = await vd.tasksFromText(imp.text);
        if (items.length) {
          groups.push({ heading, items });
          const trimmed = imp.text.trim();
          for (const item of items) detailsByItem.set(item, trimmed);
        }
      } catch (e) {
        failed.push(`${heading ? `${heading}: ` : ''}${errorMessage(e)}`);
      }
    }
  } finally {
    suggesting = false;
  }

  if (!groups.length) {
    hideBanner();
    await createDirectly();
    if (failed.length) {
      showBanner(`Aufgabe direkt angelegt (KI nicht verfügbar: ${failed[0]})`, 'info');
    }
    return;
  }
  if (failed.length) showBanner(failed.join('\n'));
  else hideBanner();

  const chosen = await choiceDialog('Aufgaben übernehmen', groups, 'Ins Board übernehmen');
  if (!chosen?.length) return;
  const inputs: TaskInput[] = chosen.map((title) => {
    const details = detailsByItem.get(title);
    return details ? { title, details } : title;
  });
  await run(vd.addTasks(inputs));
}

// Zahl offener Aufgaben (Neu + In Bearbeitung) im Navigations-Tab.
function showTaskCount(tasks: Task[]): void {
  const open = tasks.filter((t) => t.status !== 'done').length;
  $('tasks-count').textContent = open ? String(open) : '';
}

export async function refreshTaskCount(): Promise<void> {
  showTaskCount(await vd.listTasks());
}

export async function renderBoard(): Promise<void> {
  const tasks = await vd.listTasks();
  showTaskCount(tasks);
  $('task-board').replaceChildren(
    ...TASK_STATUSES.map((status) =>
      column(
        status,
        tasks.filter((t) => t.status === status),
      ),
    ),
  );
  dictation.update();
}

// Änderung ausführen, Fehler melden und Board neu laden – der gespeicherte Stand gewinnt.
async function run(action: Promise<unknown>): Promise<void> {
  try {
    await action;
  } catch (e) {
    showBanner(errorMessage(e));
  }
  await renderBoard();
}

function column(status: TaskStatus, tasks: Task[]): HTMLElement {
  const col = el('div', undefined, `column ${status}`);
  const head = el('div', undefined, 'column-head');
  head.append(el('h2', TASK_STATUS_LABEL[status]), el('span', String(tasks.length), 'count'));
  col.append(head);
  if (status === 'new') col.append(quickAdd());
  const list = el('div', undefined, 'column-cards');
  list.append(...(tasks.length ? tasks.map(card) : [el('p', 'Keine Aufgaben', 'muted empty')]));
  col.append(list);

  col.addEventListener('dragover', (e) => {
    if (!draggedId) return;
    e.preventDefault();
    col.classList.add('drop-target');
    const next = [...list.querySelectorAll<HTMLElement>('.task-card:not(.dragging)')].find((c) => {
      const r = c.getBoundingClientRect();
      return e.clientY < r.top + r.height / 2;
    });
    list.insertBefore(marker, next ?? null);
  });
  col.addEventListener('dragleave', (e) => {
    if (col.contains(e.relatedTarget as Node | null)) return;
    col.classList.remove('drop-target');
    marker.remove();
  });
  col.addEventListener('drop', (e) => {
    e.preventDefault();
    if (!draggedId) return;
    const index = [...list.querySelectorAll('.task-card:not(.dragging), .drop-marker')].indexOf(
      marker,
    );
    void run(vd.moveTask(draggedId, status, Math.max(0, index)));
  });
  return col;
}

function quickAdd(): HTMLElement {
  const input = el('input', undefined, 'quick-add');
  input.type = 'text';
  input.placeholder = 'Aufgabe eingeben und Enter drücken';
  input.value = draft;
  input.addEventListener('input', () => (draft = input.value));
  input.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter' || !input.value.trim()) return;
    try {
      const added = await vd.addTasks([input.value]);
      if (!added.length) showBanner('Diese Aufgabe steht schon im Board');
      draft = '';
    } catch (err) {
      showBanner(errorMessage(err));
    }
    await renderBoard();
    document.querySelector<HTMLInputElement>('#task-board .quick-add')?.focus();
  });
  const mic = button('', () => void dictation.toggle(), 'task-mic');
  const row = el('div', undefined, 'quick-add-row');
  row.append(input, mic);
  return row;
}

function card(task: Task): HTMLElement {
  const node = el('div', undefined, 'task-card');
  node.draggable = true;
  const title = el('div', task.title, 'task-title');
  title.title = 'Doppelklick zum Bearbeiten';
  title.addEventListener('dblclick', () => editTitle(node, title, task));
  const remove = button('', () => void run(vd.deleteTask(task.id)), 'icon-btn danger task-delete');
  remove.title = 'Löschen';
  remove.append(icon('x'));
  const head = el('div', undefined, 'task-head');
  head.append(title, remove);
  node.append(head);
  if (task.source) {
    const { sessionId, sessionTitle } = task.source;
    const srcBtn = button('', () => openMeeting(sessionId), 'link-btn task-source');
    srcBtn.append(icon('arrow-up-right'), document.createTextNode(`${sessionTitle} · ${DATE.format(task.createdAt)}`));
    node.append(srcBtn);
  }
  if (task.details) {
    const details = el('details', undefined, 'task-details');
    details.append(el('summary', 'Text anzeigen'), el('div', task.details, 'task-details-body'));
    details.addEventListener('mousedown', (e) => e.stopPropagation());
    details.addEventListener('dragstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    node.append(details);
  }
  if (task.doneAt) {
    node.append(
      el(
        'div',
        `Erledigt ${DATE.format(task.doneAt)} · wird am ${DATE.format(task.doneAt + DONE_RETENTION_MS)} gelöscht`,
        'muted task-meta',
      ),
    );
  }

  node.addEventListener('dragstart', (e) => {
    draggedId = task.id;
    e.dataTransfer?.setData('text/plain', task.id);
    node.classList.add('dragging');
  });
  node.addEventListener('dragend', () => {
    draggedId = null;
    node.classList.remove('dragging');
    marker.remove();
    for (const c of document.querySelectorAll('.drop-target')) c.classList.remove('drop-target');
  });
  return node;
}

// Titel inline bearbeiten: Enter/Fokusverlust speichert, Esc bricht ab.
function editTitle(node: HTMLElement, title: HTMLElement, task: Task): void {
  const input = el('input', undefined, 'task-edit');
  input.type = 'text';
  input.value = task.title;
  node.draggable = false;
  let finished = false;
  const finish = (save: boolean) => {
    if (finished) return;
    finished = true;
    const value = input.value.trim();
    if (save && value && value !== task.title) {
      void run(vd.renameTask(task.id, value));
      return;
    }
    input.replaceWith(title);
    node.draggable = true;
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  title.replaceWith(input);
  input.focus();
  input.select();
}

// To-dos einer Meeting-Zusammenfassung mit Auswahl zur Übernahme ins Board.
export function actionItemsSection(
  session: Session,
  tasks: Task[],
  onAdded: () => void,
): HTMLElement[] {
  const items = session.summary?.actionItems ?? [];
  if (!items.length) return [];
  const inBoard = new Set(
    tasks.filter((t) => t.source?.sessionId === session.id).map((t) => taskKey(t.title)),
  );
  const pending: { box: HTMLInputElement; title: string }[] = [];
  const ul = el('ul', undefined, 'action-items');
  for (const title of items) {
    const label = el('label', undefined, 'check');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = true;
    if (inBoard.has(taskKey(title))) {
      box.disabled = true;
      label.append(box, title, el('span', 'im Board', 'badge sent'));
    } else {
      pending.push({ box, title });
      label.append(box, title);
    }
    const li = el('li');
    li.append(label);
    ul.append(li);
  }
  if (!pending.length) return [el('h3', 'To-dos'), ul];

  const add = button('', async () => {
    add.disabled = true;
    try {
      await vd.addTasks(
        pending.filter((p) => p.box.checked).map((p) => p.title),
        { sessionId: session.id, sessionTitle: session.title },
      );
      await refreshTaskCount();
    } catch (e) {
      showBanner(errorMessage(e));
    }
    onAdded();
  });
  const updateLabel = () => {
    const n = pending.filter((p) => p.box.checked).length;
    add.textContent = `Ins Board übernehmen (${n})`;
    add.disabled = n === 0;
  };
  for (const p of pending) p.box.addEventListener('change', updateLabel);
  updateLabel();
  return [el('h3', 'To-dos'), ul, add];
}
