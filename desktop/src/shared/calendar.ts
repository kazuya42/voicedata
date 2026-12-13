// Termin-Formatierung (RFC-5545 .ics, Google Kalender, Microsoft Outlook / 365)
// sowie lokaler Datums-/Uhrzeit-Parser als Offline-Fallback ohne KI-Key.
import type { CalendarEventDraft } from './types';

const pad = (n: number): string => String(n).padStart(2, '0');

export function toLocalDateTimeInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function parseLocalDateTimeInput(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(value.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const hour = m[4] ? Number(m[4]) : 0;
  const minute = m[5] ? Number(m[5]) : 0;
  const d = new Date(year, month, day, hour, minute, 0, 0);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function defaultEventDraft(
  refMs: number,
  title = 'Folgetermin',
  description = '',
): CalendarEventDraft {
  const base = new Date(refMs);
  base.setDate(base.getDate() + 1);
  base.setHours(10, 0, 0, 0);
  const end = new Date(base.getTime() + 60 * 60_000);
  return {
    title: title.trim() || 'Folgetermin',
    startIso: toLocalDateTimeInput(base.getTime()),
    endIso: toLocalDateTimeInput(end.getTime()),
    allDay: false,
    location: '',
    description: description.trim(),
  };
}

const WEEKDAYS: Record<string, number> = {
  sonntag: 0,
  montag: 1,
  dienstag: 2,
  mittwoch: 3,
  donnerstag: 4,
  freitag: 5,
  samstag: 6,
  sonnabend: 6,
};

const MONTHS: Record<string, number> = {
  januar: 0,
  februar: 1,
  märz: 2,
  maerz: 2,
  april: 3,
  mai: 4,
  juni: 5,
  juli: 6,
  august: 7,
  september: 8,
  oktober: 9,
  november: 10,
  dezember: 11,
};

// Erkennt deutsche Datums- und Zeitangaben in Sätzen (Fallback ohne KI & für Einzelzeilen).
export function extractHeuristicEvents(
  text: string,
  refMs: number,
  fallbackTitle: string,
): CalendarEventDraft[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*(?:Ich|Teilnehmer):\s*/i, '').trim())
    .filter(Boolean);

  const results: CalendarEventDraft[] = [];
  const seen = new Set<string>();
  const ref = new Date(refMs);

  for (const line of lines) {
    let targetDate: Date | null = null;

    // 1) Explizites Datum: DD.MM.YYYY oder DD.MM.
    const dmy = /\b(\d{1,2})\.(\d{1,2})\.(\d{2,4})?(?!\d)/.exec(line);
    // 2) ISO-Datum: YYYY-MM-DD
    const iso = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(line);
    // 3) "17. Dezember" / "5. Januar 2027"
    const namedMonth =
      /\b(\d{1,2})\.\s*(januar|februar|märz|maerz|april|mai|juni|juli|august|september|oktober|november|dezember)(?:\s+(20\d{2}))?\b/i.exec(
        line,
      );

    if (iso) {
      targetDate = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 10, 0, 0, 0);
    } else if (namedMonth) {
      const day = Number(namedMonth[1]);
      const month = MONTHS[namedMonth[2].toLowerCase()];
      let year = namedMonth[3] ? Number(namedMonth[3]) : ref.getFullYear();
      const cand = new Date(year, month, day, 10, 0, 0, 0);
      if (!namedMonth[3] && cand.getTime() < refMs - 24 * 3600_000) year += 1;
      targetDate = new Date(year, month, day, 10, 0, 0, 0);
    } else if (dmy) {
      const day = Number(dmy[1]);
      const month = Number(dmy[2]) - 1;
      if (day >= 1 && day <= 31 && month >= 0 && month <= 11) {
        let year = dmy[3]
          ? dmy[3].length === 2
            ? 2000 + Number(dmy[3])
            : Number(dmy[3])
          : ref.getFullYear();
        const cand = new Date(year, month, day, 10, 0, 0, 0);
        if (!dmy[3] && cand.getTime() < refMs - 24 * 3600_000) year += 1;
        targetDate = new Date(year, month, day, 10, 0, 0, 0);
      }
    } else if (/\bübermorgen\b/i.test(line)) {
      targetDate = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + 2, 10, 0, 0, 0);
    } else if (/\bmorgen\b/i.test(line)) {
      targetDate = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + 1, 10, 0, 0, 0);
    } else if (/\bheute\b/i.test(line)) {
      targetDate = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), 10, 0, 0, 0);
    } else {
      const wdMatch =
        /\b(nächsten?\s+|kommenden?\s+)?(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag)\b/i.exec(
          line,
        );
      if (wdMatch) {
        const targetWd = WEEKDAYS[wdMatch[2].toLowerCase()];
        let diff = (targetWd - ref.getDay() + 7) % 7;
        if (diff === 0) diff = 7;
        targetDate = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + diff, 10, 0, 0, 0);
      }
    }

    if (!targetDate) continue;

    // Uhrzeit / Zeitspanne: "von 14:00 bis 15:30", "14:30 Uhr", "um 14 Uhr"
    let startHour = 10;
    let startMin = 0;
    let endHour = 11;
    let endMin = 0;
    let hasTime = false;

    const rangeMatch =
      /\b(?:von\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(?:uhr\s*)?(?:bis|–|-)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(?:uhr)?\b/i.exec(
        line,
      );
    const singleTime =
      /\b(?:um|ab|gegen)\s+(\d{1,2})(?:[:.](\d{2}))?\s*(?:uhr)?\b/i.exec(line) ??
      /\b(\d{1,2})[:.](\d{2})\s*uhr\b/i.exec(line) ??
      /\b(\d{1,2})\s*uhr\b/i.exec(line);

    if (rangeMatch) {
      const h1 = Number(rangeMatch[1]);
      const m1 = rangeMatch[2] ? Number(rangeMatch[2]) : 0;
      const h2 = Number(rangeMatch[3]);
      const m2 = rangeMatch[4] ? Number(rangeMatch[4]) : 0;
      if (h1 <= 23 && m1 <= 59 && h2 <= 23 && m2 <= 59) {
        startHour = h1;
        startMin = m1;
        endHour = h2;
        endMin = m2;
        hasTime = true;
      }
    } else if (singleTime) {
      const h = Number(singleTime[1]);
      const m = singleTime[2] ? Number(singleTime[2]) : 0;
      if (h <= 23 && m <= 59) {
        startHour = h;
        startMin = m;
        const durMinMatch = /\b(\d{1,3})\s*(?:minuten|min)\b/i.exec(line);
        const durMin = durMinMatch ? Math.max(15, Number(durMinMatch[1])) : 60;
        const totalEnd = h * 60 + m + durMin;
        endHour = Math.floor(totalEnd / 60) % 24;
        endMin = totalEnd % 60;
        hasTime = true;
      }
    }

    const start = new Date(
      targetDate.getFullYear(),
      targetDate.getMonth(),
      targetDate.getDate(),
      startHour,
      startMin,
      0,
      0,
    );
    let end = new Date(
      targetDate.getFullYear(),
      targetDate.getMonth(),
      targetDate.getDate(),
      endHour,
      endMin,
      0,
      0,
    );
    if (end.getTime() <= start.getTime()) {
      end = new Date(start.getTime() + 60 * 60_000);
    }

    const startIso = toLocalDateTimeInput(start.getTime());
    const endIso = toLocalDateTimeInput(end.getTime());
    const cleanedTitle = line.length <= 80 ? line : `${line.slice(0, 77).trimEnd()}…`;
    const key = `${startIso}|${cleanedTitle.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    results.push({
      title: cleanedTitle || fallbackTitle || 'Termin',
      startIso,
      endIso,
      allDay: !hasTime && /\bganztägig\b/i.test(line),
      location: '',
      description: line,
    });
  }

  return results;
}

function toUtcCompact(d: Date): string {
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

function toLocalDateCompact(d: Date): string {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

function escapeIcsText(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function foldIcsLine(line: string): string {
  if (line.length <= 73) return line;
  const chunks: string[] = [];
  let i = 0;
  chunks.push(line.slice(0, 73));
  i = 73;
  while (i < line.length) {
    chunks.push(` ${line.slice(i, i + 72)}`);
    i += 72;
  }
  return chunks.join('\r\n');
}

export function buildIcs(events: CalendarEventDraft[], nowMs = Date.now()): string {
  const stamp = toUtcCompact(new Date(nowMs));
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//VoiceData Desktop//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  events.forEach((ev, idx) => {
    const start = parseLocalDateTimeInput(ev.startIso) ?? new Date(nowMs + 3600_000);
    let end = parseLocalDateTimeInput(ev.endIso) ?? new Date(start.getTime() + 3600_000);
    if (end.getTime() <= start.getTime()) end = new Date(start.getTime() + 3600_000);

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:voicedata-${nowMs}-${idx}@voicedata.desktop`);
    lines.push(`DTSTAMP:${stamp}`);
    if (ev.allDay) {
      const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
      const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
      const exclusiveEnd =
        endDay.getTime() <= startDay.getTime()
          ? new Date(startDay.getFullYear(), startDay.getMonth(), startDay.getDate() + 1)
          : new Date(endDay.getFullYear(), endDay.getMonth(), endDay.getDate() + 1);
      lines.push(`DTSTART;VALUE=DATE:${toLocalDateCompact(startDay)}`);
      lines.push(`DTEND;VALUE=DATE:${toLocalDateCompact(exclusiveEnd)}`);
    } else {
      lines.push(`DTSTART:${toUtcCompact(start)}`);
      lines.push(`DTEND:${toUtcCompact(end)}`);
    }
    lines.push(foldIcsLine(`SUMMARY:${escapeIcsText(ev.title.trim() || 'Termin')}`));
    if (ev.location.trim()) {
      lines.push(foldIcsLine(`LOCATION:${escapeIcsText(ev.location.trim())}`));
    }
    if (ev.description.trim()) {
      lines.push(foldIcsLine(`DESCRIPTION:${escapeIcsText(ev.description.trim())}`));
    }
    lines.push('END:VEVENT');
  });

  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

export function buildGoogleCalendarUrl(ev: CalendarEventDraft): string {
  const start = parseLocalDateTimeInput(ev.startIso) ?? new Date();
  let end = parseLocalDateTimeInput(ev.endIso) ?? new Date(start.getTime() + 3600_000);
  if (end.getTime() <= start.getTime()) end = new Date(start.getTime() + 3600_000);

  let dates: string;
  if (ev.allDay) {
    const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    const exclusiveEnd =
      endDay.getTime() <= startDay.getTime()
        ? new Date(startDay.getFullYear(), startDay.getMonth(), startDay.getDate() + 1)
        : new Date(endDay.getFullYear(), endDay.getMonth(), endDay.getDate() + 1);
    dates = `${toLocalDateCompact(startDay)}/${toLocalDateCompact(exclusiveEnd)}`;
  } else {
    dates = `${toUtcCompact(start)}/${toUtcCompact(end)}`;
  }

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: ev.title.trim() || 'Termin',
    dates,
  });
  if (ev.description.trim()) params.set('details', ev.description.trim());
  if (ev.location.trim()) params.set('location', ev.location.trim());
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function buildOutlookWebUrl(
  ev: CalendarEventDraft,
  variant: 'office365' | 'live' = 'office365',
): string {
  const start = parseLocalDateTimeInput(ev.startIso) ?? new Date();
  let end = parseLocalDateTimeInput(ev.endIso) ?? new Date(start.getTime() + 3600_000);
  if (end.getTime() <= start.getTime()) end = new Date(start.getTime() + 3600_000);

  const host = variant === 'live' ? 'https://outlook.live.com' : 'https://outlook.office.com';
  const fmtDateOnly = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  const params = new URLSearchParams({
    path: '/calendar/action/compose',
    rru: 'addevent',
    subject: ev.title.trim() || 'Termin',
    startdt: ev.allDay ? fmtDateOnly(start) : start.toISOString(),
    enddt: ev.allDay
      ? fmtDateOnly(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1))
      : end.toISOString(),
    allday: ev.allDay ? 'true' : 'false',
  });
  if (ev.description.trim()) params.set('body', ev.description.trim());
  if (ev.location.trim()) params.set('location', ev.location.trim());
  return `${host}/calendar/0/deeplink/compose?${params.toString()}`;
}
