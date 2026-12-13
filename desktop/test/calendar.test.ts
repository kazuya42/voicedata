import { describe, it, expect } from 'vitest';
import {
  buildIcs,
  buildGoogleCalendarUrl,
  buildOutlookWebUrl,
  extractHeuristicEvents,
} from '../src/shared/calendar';
import type { CalendarEventDraft } from '../src/shared/types';

describe('calendar shared utilities', () => {
  it('buildIcs handles timed events, escaping, CRLF, allDay, and multiple events', () => {
    const events: CalendarEventDraft[] = [
      {
        title: 'Meeting; with, comma\nand newline',
        startIso: '2026-12-18T14:30',
        endIso: '2026-12-18T15:30',
        allDay: false,
        location: 'Office; Room 1, Floor 2',
        description: 'Discussing project; milestones, goals\nnext steps',
      },
      {
        title: 'Ganztägiges Event',
        startIso: '2026-12-19T00:00',
        endIso: '2026-12-19T00:00',
        allDay: true,
        location: '',
        description: '',
      },
    ];

    const ics = buildIcs(events, 1700000000000);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('END:VCALENDAR');
    expect(ics).toContain('SUMMARY:Meeting\\; with\\, comma\\nand newline');
    expect(ics).toContain('LOCATION:Office\\; Room 1\\, Floor 2');
    expect(ics).toContain('DESCRIPTION:Discussing project\\; milestones\\, goals\\nnext steps');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261219');
    expect(ics).toContain('DTEND;VALUE=DATE:20261220');
    expect(ics.includes('\r\n')).toBe(true);
  });

  it('buildGoogleCalendarUrl and buildOutlookWebUrl produce correct query params and URLs', () => {
    const ev: CalendarEventDraft = {
      title: 'Review',
      startIso: '2026-12-18T10:00',
      endIso: '2026-12-18T11:00',
      allDay: false,
      location: 'Zoom',
      description: 'Quarterly review',
    };

    const gUrl = buildGoogleCalendarUrl(ev);
    expect(gUrl).toContain('https://calendar.google.com/calendar/render?');
    expect(gUrl).toContain('action=TEMPLATE');
    expect(gUrl).toContain('text=Review');
    expect(gUrl).toContain('location=Zoom');
    expect(gUrl).toContain('details=Quarterly+review');

    const o365Url = buildOutlookWebUrl(ev, 'office365');
    expect(o365Url).toContain('https://outlook.office.com/calendar/0/deeplink/compose?');
    expect(o365Url).toContain('subject=Review');

    const liveUrl = buildOutlookWebUrl(ev, 'live');
    expect(liveUrl).toContain('https://outlook.live.com/calendar/0/deeplink/compose?');
    expect(liveUrl).toContain('subject=Review');
  });

  it('extractHeuristicEvents parses explicit German date + time, time range, and relative weekday', () => {
    // Reference date: Thursday, Dec 10, 2026 12:00:00
    const refMs = new Date(2026, 11, 10, 12, 0, 0).getTime();

    const text = [
      'Folgetermin am 18.12.2026 um 14:30 Uhr',
      'morgen von 10:00 bis 11:30 Uhr Kick-off',
      'am Freitag um 9 Uhr',
    ].join('\n');

    const extracted = extractHeuristicEvents(text, refMs, 'Fallback');
    expect(extracted.length).toBeGreaterThanOrEqual(3);

    // 18.12.2026 14:30 - 15:30
    const ev1 = extracted.find((e) => e.title.includes('18.12.2026'));
    expect(ev1).toBeDefined();
    expect(ev1?.startIso).toBe('2026-12-18T14:30');
    expect(ev1?.endIso).toBe('2026-12-18T15:30');

    // morgen (Dec 11) 10:00 - 11:30
    const ev2 = extracted.find((e) => e.title.includes('morgen'));
    expect(ev2).toBeDefined();
    expect(ev2?.startIso).toBe('2026-12-11T10:00');
    expect(ev2?.endIso).toBe('2026-12-11T11:30');

    // am Freitag (Dec 11, since ref is Dec 10 Thursday, Friday is Dec 11) um 9 Uhr
    const ev3 = extracted.find((e) => e.title.includes('Freitag'));
    expect(ev3).toBeDefined();
    expect(ev3?.startIso).toBe('2026-12-11T09:00');
  });
});
