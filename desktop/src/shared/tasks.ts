// Aufgaben-Board: Regeln, die Main-Prozess (Speicher) und Renderer (Anzeige) teilen.
import type { TaskStatus } from './types';

export const TASK_STATUSES: TaskStatus[] = ['new', 'doing', 'done'];

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  new: 'Neu',
  doing: 'In Bearbeitung',
  done: 'Fertig',
};

// Erledigte Aufgaben werden nach 14 Tagen in „Fertig“ automatisch gelöscht.
export const DONE_RETENTION_MS = 14 * 24 * 60 * 60 * 1000;

// Vergleichsschlüssel für Dubletten: Groß-/Kleinschreibung und Leerraum egal.
export function taskKey(title: string): string {
  return title.trim().replace(/\s+/g, ' ').toLowerCase();
}
