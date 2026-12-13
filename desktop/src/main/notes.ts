// Notizen: eine JSON-Datei im App-Datenordner; zuletzt bearbeitete zuerst.
import fs from 'node:fs';
import path from 'node:path';
import type { Note } from '../shared/types';
import { writeFileAtomic } from './fsutil';

export class NoteStore {
  private readonly file: string;

  constructor(
    dir: string,
    private readonly now: () => number = Date.now,
  ) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'notes.json');
  }

  list(): Note[] {
    return this.load().sort((a, b) => b.updatedAt - a.updatedAt);
  }

  create(text: string): Note {
    const now = this.now();
    const note: Note = {
      id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
      text,
      createdAt: now,
      updatedAt: now,
    };
    this.persist([...this.load(), note]);
    return note;
  }

  update(id: string, text: string): void {
    const list = this.load();
    const note = list.find((n) => n.id === id);
    if (!note || note.text === text) return;
    note.text = text;
    note.updatedAt = this.now();
    this.persist(list);
  }

  delete(id: string): void {
    this.persist(this.load().filter((n) => n.id !== id));
  }

  private load(): Note[] {
    try {
      const raw: unknown = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return Array.isArray(raw) ? (raw as Note[]) : [];
    } catch {
      return [];
    }
  }

  private persist(list: Note[]): void {
    writeFileAtomic(this.file, JSON.stringify(list));
  }
}
