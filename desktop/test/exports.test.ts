import { describe, expect, test } from 'vitest';
import {
  buildDesktopOrderCsv,
  buildOrdersListCsv,
  tasksToMarkdown,
  noteToMarkdown,
  sessionToNoteText,
} from '../src/shared/exports';
import type { ParsedFields, Transcript } from '../../src/lib/types';
import type { Session, Task } from '../src/shared/types';

const baseFields: ParsedFields = {
  customerName: 'Max Mustermann',
  customerEmail: 'max@example.com',
  customerStreet: 'Hauptstr. 1',
  customerZip: '10115',
  customerCity: 'Berlin',
  productName: 'Widget A',
  productNumber: 'W-100',
  quantity: 2,
  deliveryName: '',
  deliveryStreet: '',
  deliveryZip: '',
  deliveryCity: '',
};

describe('exports helpers', () => {
  test('buildDesktopOrderCsv builds valid CSV including Artikelnummer', () => {
    const csv = buildDesktopOrderCsv(baseFields);
    expect(csv).toContain('Kunde,Email,Strasse,PLZ,Ort,Produkt,Artikelnummer,Menge');
    expect(csv).toContain('"Max Mustermann"');
    expect(csv).toContain('"W-100"');
  });

  test('buildOrdersListCsv builds list CSV', () => {
    const transcript: Transcript = {
      id: 't-1',
      createdAt: '2026-12-13T10:00:00.000Z',
      transcriptText: 'Zwei Stück Widget A für Anna',
      status: 'sent',
      sentTarget: 'shopware',
      fields: {
        ...baseFields,
        customerName: 'Anna',
        customerEmail: 'anna@example.com',
        productName: 'Item',
      },
      resultInfo: 'Success',
    };
    const csv = buildOrdersListCsv([transcript]);
    expect(csv).toContain('Datum,Status,Zielsystem');
    expect(csv).toContain('"Gesendet"');
    expect(csv).toContain('"Shopware"');
    expect(csv).toContain('"Anna"');
  });

  test('tasksToMarkdown formats tasks correctly', () => {
    const tasks: Task[] = [
      {
        id: '1',
        title: 'Task One',
        status: 'new',
        order: 0,
        createdAt: 1000,
        updatedAt: 1000,
      },
      {
        id: '2',
        title: 'Task Two',
        status: 'done',
        order: 0,
        createdAt: 1000,
        updatedAt: 1000,
        details: 'Some details',
      },
    ];
    const md = tasksToMarkdown(tasks);
    expect(md).toContain('# Aufgaben');
    expect(md).toContain('- [ ] Task One');
    expect(md).toContain('- [x] Task Two');
    expect(md).toContain('> Some details');
  });

  test('noteToMarkdown formats note correctly', () => {
    const res = noteToMarkdown('# Meine Notiz\n\nErster Gedanke');
    expect(res.filename).toBe('Meine Notiz.md');
    expect(res.content).toBe('# Meine Notiz\n\nErster Gedanke\n');
  });

  test('sessionToNoteText formats title, date/time range, summary/keyPoints/actionItems, and ok transcript segments while skipping failed segments', () => {
    const session: Session = {
      id: 's-1',
      title: 'Project Sync',
      startedAt: new Date('2026-12-13T10:00:00.000Z').getTime(),
      endedAt: new Date('2026-12-13T10:30:00.000Z').getTime(),
      summary: {
        overview: 'Overview text here',
        keyPoints: [
          { topic: 'Topic 1', points: ['Point A', 'Point B'] },
        ],
        actionItems: ['Do task 1'],
        generatedAt: Date.now(),
      },
      segments: [
        {
          id: 'seg-1',
          channel: 'mic',
          startedAt: new Date('2026-12-13T10:00:05.000Z').getTime(),
          endedAt: new Date('2026-12-13T10:00:10.000Z').getTime(),
          text: 'Hello team',
          status: 'ok',
        },
        {
          id: 'seg-2',
          channel: 'system',
          startedAt: new Date('2026-12-13T10:00:15.000Z').getTime(),
          endedAt: new Date('2026-12-13T10:00:20.000Z').getTime(),
          text: 'Failed segment text',
          status: 'failed',
        },
      ],
    };

    const text = sessionToNoteText(session);
    expect(text).toContain('Project Sync');
    expect(text).toContain('Zusammenfassung\nOverview text here');
    expect(text).toContain('Kernpunkte\nTopic 1\n- Point A\n- Point B');
    expect(text).toContain('To-dos\n- Do task 1');
    expect(text).toContain('Transkript');
    expect(text).toContain('Ich: Hello team');
    expect(text).not.toContain('Failed segment text');
  });

  test('sessionToNoteText works cleanly without a summary when only raw transcript segments exist', () => {
    const session: Session = {
      id: 's-2',
      title: 'Raw Chat',
      startedAt: new Date('2026-12-13T11:00:00.000Z').getTime(),
      endedAt: new Date('2026-12-13T11:10:00.000Z').getTime(),
      segments: [
        {
          id: 'seg-3',
          channel: 'mic',
          startedAt: new Date('2026-12-13T11:00:05.000Z').getTime(),
          endedAt: new Date('2026-12-13T11:10:05.000Z').getTime(),
          text: 'Just raw audio',
          status: 'ok',
        },
      ],
    };

    const text = sessionToNoteText(session);
    expect(text).toContain('Raw Chat');
    expect(text).not.toContain('Zusammenfassung');
    expect(text).toContain('Transkript');
    expect(text).toContain('Ich: Just raw audio');
  });
});
