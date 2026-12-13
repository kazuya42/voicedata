// Aufgaben-Board (Neu / In Bearbeitung / Fertig): eine JSON-Datei im App-Datenordner.
// Erledigte Aufgaben werden nach DONE_RETENTION_MS beim Lesen automatisch gelöscht.
import fs from 'node:fs';
import path from 'node:path';
import { DONE_RETENTION_MS, taskKey } from '../shared/tasks';
import type { Task, TaskInput, TaskSource, TaskStatus } from '../shared/types';
import { writeFileAtomic } from './fsutil';

export class TaskStore {
  private readonly file: string;

  constructor(
    dir: string,
    private readonly now: () => number = Date.now,
  ) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'tasks.json');
  }

  // Nach Position sortiert; der Renderer gruppiert nach Spalte.
  list(): Task[] {
    return this.load().sort((a, b) => a.order - b.order);
  }

  // Hängt neue Aufgaben unten an „Neu“ an. Leere Titel und Dubletten (gleiches Meeting bzw.
  // manuell, gleicher Text) werden übersprungen; liefert nur die tatsächlich angelegten.
  add(items: TaskInput[], source?: TaskSource): Task[] {
    const list = this.load();
    const seen = new Set(
      list.filter((t) => t.source?.sessionId === source?.sessionId).map((t) => taskKey(t.title)),
    );
    let order = Math.max(-1, ...list.filter((t) => t.status === 'new').map((t) => t.order)) + 1;
    const now = this.now();
    const added: Task[] = [];
    for (const raw of items) {
      const title = (typeof raw === 'string' ? raw : raw.title).trim();
      const details = typeof raw === 'string' ? undefined : raw.details?.trim() || undefined;
      const key = taskKey(title);
      if (!title || seen.has(key)) continue;
      seen.add(key);
      added.push({
        id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
        title,
        ...(details && { details }),
        status: 'new',
        order: order++,
        createdAt: now,
        updatedAt: now,
        ...(source && { source }),
      });
    }
    if (added.length) this.persist([...list, ...added]);
    return added;
  }

  rename(id: string, title: string): void {
    const trimmed = title.trim();
    if (!trimmed) throw new Error('Aufgabe darf nicht leer sein');
    const list = this.load();
    const task = list.find((t) => t.id === id);
    if (!task) return;
    task.title = trimmed;
    task.updatedAt = this.now();
    this.persist(list);
  }

  // Verschiebt die Aufgabe an Position `index` der Zielspalte (gezählt ohne die Aufgabe selbst)
  // und nummeriert Quell- und Zielspalte lückenlos neu.
  move(id: string, status: TaskStatus, index: number): void {
    const list = this.load();
    const task = list.find((t) => t.id === id);
    if (!task) return;
    const from = task.status;
    const target = list
      .filter((t) => t.status === status && t.id !== id)
      .sort((a, b) => a.order - b.order);
    target.splice(Math.max(0, Math.min(index, target.length)), 0, task);
    if (from !== status) {
      task.status = status;
      task.updatedAt = this.now();
      if (status === 'done') task.doneAt = task.updatedAt;
      else delete task.doneAt;
      list
        .filter((t) => t.status === from)
        .sort((a, b) => a.order - b.order)
        .forEach((t, i) => (t.order = i));
    }
    target.forEach((t, i) => (t.order = i));
    this.persist(list);
  }

  delete(id: string): void {
    this.persist(this.load().filter((t) => t.id !== id));
  }

  private load(): Task[] {
    let list: Task[];
    try {
      const raw: unknown = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      list = Array.isArray(raw) ? (raw as Task[]) : [];
    } catch {
      return [];
    }
    const cutoff = this.now() - DONE_RETENTION_MS;
    const kept = list.filter((t) => !(t.status === 'done' && (t.doneAt ?? t.updatedAt) < cutoff));
    if (kept.length !== list.length) this.persist(kept);
    return kept;
  }

  private persist(list: Task[]): void {
    writeFileAtomic(this.file, JSON.stringify(list));
  }
}
