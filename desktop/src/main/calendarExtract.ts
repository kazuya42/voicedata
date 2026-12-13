// Termine aus Meeting-Transkripten per KI extrahieren (mit lokalem Datums-/Uhrzeit-Fallback ohne KI).
import type { LlmConfig } from '../../../src/lib/llm';
import { chatCompletion, parseJsonContent } from '../../../src/lib/llm';
import {
  defaultEventDraft,
  extractHeuristicEvents,
  parseLocalDateTimeInput,
  toLocalDateTimeInput,
} from '../shared/calendar';
import type { CalendarEventDraft } from '../shared/types';

const CALENDAR_PROMPT = `You extract concrete calendar appointments, follow-up meetings, calls, deadlines with dates, or scheduled events from a meeting transcript.

Rules:
- Use the provided Reference Date/Time (when the meeting took place) to resolve relative expressions like "morgen", "nächsten Dienstag", "am Freitag um 14 Uhr", "in zwei Wochen".
- Format startIso and endIso strictly as local wall-clock "YYYY-MM-DDTHH:mm" (24-hour clock).
- If no duration or end time is stated for a timed appointment, default endIso to 60 minutes after startIso.
- Set allDay: true ONLY when a full-day event or date without any specific time of day was agreed (then use T09:00 to T18:00 on that date).
- Include location (address, room, Zoom/Teams/Meet note) if mentioned, else "".
- Write title and description in the same language as the transcript (German transcript → German).
- Only extract genuine appointments or scheduled dates mentioned in the text. If none are mentioned at all, return {"events": []}.

Respond ONLY with a JSON object in this format:
{
  "events": [
    {
      "title": "Folgetermin Angebot Firma Schmidt",
      "startIso": "2026-12-17T14:00",
      "endIso": "2026-12-17T15:00",
      "allDay": false,
      "location": "",
      "description": "Besprechung des finalen Angebots"
    }
  ]
}`;

function normalizeEvent(raw: unknown, refMs: number, fallbackTitle: string): CalendarEventDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : fallbackTitle;
  const startStr = typeof obj.startIso === 'string' ? obj.startIso.trim() : '';
  const startDate = parseLocalDateTimeInput(startStr);
  if (!startDate) return null;
  const endStr = typeof obj.endIso === 'string' ? obj.endIso.trim() : '';
  let endDate = parseLocalDateTimeInput(endStr);
  if (!endDate || endDate.getTime() <= startDate.getTime()) {
    endDate = new Date(startDate.getTime() + 60 * 60_000);
  }
  return {
    title: title || 'Termin',
    startIso: toLocalDateTimeInput(startDate.getTime()),
    endIso: toLocalDateTimeInput(endDate.getTime()),
    allDay: Boolean(obj.allDay),
    location: typeof obj.location === 'string' ? obj.location.trim() : '',
    description: typeof obj.description === 'string' ? obj.description.trim() : '',
  };
}

export async function extractCalendarEvents(
  text: string,
  referenceMs: number,
  fallbackTitle: string,
  llm: LlmConfig | null,
): Promise<CalendarEventDraft[]> {
  const trimmed = text.trim();
  const ref = Number.isFinite(referenceMs) && referenceMs > 0 ? referenceMs : Date.now();
  if (!trimmed) return [defaultEventDraft(ref, fallbackTitle)];

  if (llm) {
    try {
      const refDate = new Date(ref);
      const refHeader = `Reference Meeting Date/Time: ${refDate.toLocaleString('de-DE', {
        weekday: 'long',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })} (ISO local: ${toLocalDateTimeInput(ref)})\nMeeting Title: ${fallbackTitle}\n\nTranscript:\n${trimmed}`;
      const raw = await chatCompletion(llm, CALENDAR_PROMPT, refHeader, { json: true });
      const parsed = parseJsonContent(raw) as Record<string, unknown> | unknown[];
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as Record<string, unknown>)?.events)
          ? ((parsed as Record<string, unknown>).events as unknown[])
          : [];
      const events = arr
        .map((item) => normalizeEvent(item, ref, fallbackTitle))
        .filter((x): x is CalendarEventDraft => x !== null);
      if (events.length > 0) return events;
    } catch {
      // Bei KI-Fehler nahtlos auf lokale Datumserkennung zurückfallen.
    }
  }

  const heuristic = extractHeuristicEvents(trimmed, ref, fallbackTitle);
  if (heuristic.length > 0) return heuristic;
  return [defaultEventDraft(ref, `Folgetermin: ${fallbackTitle}`, trimmed.slice(0, 600))];
}
