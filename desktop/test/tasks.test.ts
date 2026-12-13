import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { TaskStore } from '../src/main/tasks';
import { DONE_RETENTION_MS } from '../src/shared/tasks';

let dir: string;
let now: number;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-tasks-'));
  now = Date.UTC(2026, 11, 10, 9, 0, 0);
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const meetingA = { sessionId: 'a', sessionTitle: 'Weekly' };
const meetingB = { sessionId: 'b', sessionTitle: 'Kundencall' };
const column = (store: TaskStore, status: string) =>
  store
    .list()
    .filter((t) => t.status === status)
    .map((t) => t.title);

describe('TaskStore', () => {
  test('adding the same to-do from one meeting twice is skipped, other meetings keep theirs', () => {
    const store = new TaskStore(dir, () => now);
    expect(store.add(['Angebot senden', 'Preisliste'], meetingA)).toHaveLength(2);
    expect(store.add(['  angebot   SENDEN ', 'Neu'], meetingA).map((t) => t.title)).toEqual(['Neu']);
    expect(store.add(['Angebot senden'], meetingB)).toHaveLength(1);
    expect(store.add(['', '   '])).toHaveLength(0);
    expect(column(store, 'new')).toEqual(['Angebot senden', 'Preisliste', 'Neu', 'Angebot senden']);
  });

  test('move inserts at the index and renumbers source and target columns', () => {
    const store = new TaskStore(dir, () => now);
    const [a, b, c] = store.add(['A', 'B', 'C']);
    store.move(b.id, 'doing', 0);
    store.move(c.id, 'doing', 0);
    expect(column(store, 'new')).toEqual(['A']);
    expect(column(store, 'doing')).toEqual(['C', 'B']);
    store.move(a.id, 'doing', 1);
    expect(column(store, 'doing')).toEqual(['C', 'A', 'B']);
    store.move(b.id, 'doing', 0); // innerhalb der Spalte nach oben
    expect(column(store, 'doing')).toEqual(['B', 'C', 'A']);
    expect(store.list().map((t) => t.order)).toEqual([0, 1, 2]);
  });

  test('done tasks are deleted 14 days after being finished; reopening clears the timer', () => {
    const store = new TaskStore(dir, () => now);
    const [a, b] = store.add(['A', 'B']);
    store.move(a.id, 'done', 0);
    store.move(b.id, 'done', 0);
    store.move(b.id, 'new', 0);
    expect(store.list().find((t) => t.id === b.id)?.doneAt).toBeUndefined();

    now += DONE_RETENTION_MS;
    expect(column(store, 'done')).toEqual(['A']);
    now += 1;
    expect(column(store, 'done')).toEqual([]);
    expect(column(new TaskStore(dir, () => now), 'new')).toEqual(['B']);
  });

  test('rename trims and rejects empty titles', () => {
    const store = new TaskStore(dir, () => now);
    const [a] = store.add(['A']);
    store.rename(a.id, '  Neuer Titel ');
    expect(store.list()[0].title).toBe('Neuer Titel');
    expect(() => store.rename(a.id, '  ')).toThrow();
  });

  test('persists and reloads task details, while plain string tasks omit details', () => {
    const store = new TaskStore(dir, () => now);
    store.add([{ title: 'Mail prüfen', details: 'Von: a@b.de\nHallo' }, 'Plain task']);
    const list = store.list();
    expect(list[0].title).toBe('Mail prüfen');
    expect(list[0].details).toBe('Von: a@b.de\nHallo');
    expect(list[1].title).toBe('Plain task');
    expect(list[1].details).toBeUndefined();

    const reloaded = new TaskStore(dir, () => now);
    expect(reloaded.list()[0].details).toBe('Von: a@b.de\nHallo');
    expect(reloaded.list()[1].details).toBeUndefined();
  });
});
