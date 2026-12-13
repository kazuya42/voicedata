// Direkte Apple-Kalender-Anbindung über den nativen EventKit-Helfer (vd-calendar)
// sowie Öffnen einer temporären .ics-Datei in der Standard-Kalender-App.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, shell } from 'electron';
import { parseLocalDateTimeInput } from '../shared/calendar';
import type {
  AppleCalendarInfo,
  AppleCalendarPushResult,
  CalendarEventDraft,
} from '../shared/types';

function calendarBin(): string {
  const file = app.isPackaged
    ? path.join(process.resourcesPath, 'vd-calendar')
    : path.join(app.getAppPath(), 'vendor', 'vd-calendar');
  if (!fs.existsSync(file)) {
    throw new Error('Apple-Kalender-Helfer (vd-calendar) fehlt – bitte „npm run calendar“ ausführen.');
  }
  return file;
}

function runCalendarHelper(args: string[], stdinJson?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(calendarBin(), args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => (stdout += chunk));
    child.stderr.on('data', (chunk: string) => (stderr += chunk));
    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(stderr.trim() || `Apple Kalender Fehler (Code ${code ?? 'unbekannt'})`));
    });
    if (stdinJson !== undefined) child.stdin.write(stdinJson, 'utf8');
    child.stdin.end();
  });
}

export async function listAppleCalendars(): Promise<AppleCalendarInfo[]> {
  if (process.platform !== 'darwin') return [];
  const out = await runCalendarHelper(['list']);
  return JSON.parse(out) as AppleCalendarInfo[];
}

export async function pushToAppleCalendar(
  events: CalendarEventDraft[],
  calendarId?: string,
): Promise<AppleCalendarPushResult> {
  if (process.platform !== 'darwin') {
    throw new Error('Direkter Apple-Kalender-Push ist nur unter macOS verfügbar.');
  }
  if (!events.length) throw new Error('Kein Termin ausgewählt.');
  const items = events.map((ev) => {
    const start = parseLocalDateTimeInput(ev.startIso) ?? new Date();
    let end = parseLocalDateTimeInput(ev.endIso) ?? new Date(start.getTime() + 3600_000);
    if (end.getTime() <= start.getTime()) end = new Date(start.getTime() + 3600_000);
    return {
      title: ev.title.trim() || 'Termin',
      startEpochMs: start.getTime(),
      endEpochMs: end.getTime(),
      allDay: ev.allDay,
      location: ev.location.trim(),
      description: ev.description.trim(),
    };
  });
  const out = await runCalendarHelper(
    ['add'],
    JSON.stringify({ calendarId: calendarId || null, events: items }),
  );
  return JSON.parse(out) as AppleCalendarPushResult;
}

export async function openIcsInCalendarApp(ics: string, title = 'termin'): Promise<void> {
  const safe = title.replace(/[/\\:*?"<>|]/g, '-').trim().slice(0, 48) || 'termin';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-ics-'));
  const file = path.join(dir, `${safe}.ics`);
  fs.writeFileSync(file, ics, 'utf8');
  const err = await shell.openPath(file);
  if (err) throw new Error(`Kalender-Datei konnte nicht geöffnet werden: ${err}`);
}
