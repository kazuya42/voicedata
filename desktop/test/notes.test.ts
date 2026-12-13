import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { NoteStore } from '../src/main/notes';

let dir: string;
let now: number;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-notes-'));
  now = Date.UTC(2026, 11, 10, 9, 0, 0);
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('NoteStore', () => {
  test('last edited note comes first; unchanged text keeps its position', () => {
    const store = new NoteStore(dir, () => now);
    const a = store.create('A');
    now += 1000;
    const b = store.create('B');
    expect(store.list().map((n) => n.text)).toEqual(['B', 'A']);

    now += 1000;
    store.update(a.id, 'A2');
    expect(store.list().map((n) => n.text)).toEqual(['A2', 'B']);

    now += 1000;
    store.update(b.id, 'B'); // keine Änderung → bleibt hinten
    expect(store.list().map((n) => n.id)).toEqual([a.id, b.id]);
  });

  test('notes persist across instances and can be deleted', () => {
    const a = new NoteStore(dir, () => now).create('Einkauf\nMilch');
    expect(new NoteStore(dir).list()[0].text).toBe('Einkauf\nMilch');
    new NoteStore(dir).delete(a.id);
    expect(new NoteStore(dir).list()).toEqual([]);
  });
});
