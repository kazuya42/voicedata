// Aufgaben aus beliebigem Text (gescannte/eingefügte E-Mail, .eml) per KI vorschlagen.
// Antwortformat wie bei den Meeting-To-dos, damit parseActionItems auch hier greift.
import type { LlmConfig } from '../../../src/lib/llm';
import { chatCompletion } from '../../../src/lib/llm';
import { parseActionItems } from './summary';

const TASKS_PROMPT = `You extract action items for the reader from a text (usually an email the reader received,
sometimes a note). Return the concrete tasks the reader has to do.

Rules:
- Each item: one short, specific, actionable sentence starting with a verb (e.g. "Angebot an Firma Schmidt senden").
- Include who/what/deadline when the text mentions it ("bis Freitag").
- Only real tasks from the text - do not invent or pad. At most 10 items. None found → empty array.
- Ignore signatures, disclaimers, quoted older messages and newsletters' boilerplate.
- Write in the same language as the text (German text → German output).

Respond ONLY with a JSON object in this format:
{"checklist": ["Task 1", "Task 2"]}`;

export async function extractTasks(text: string, llm: LlmConfig): Promise<string[]> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('Kein Text vorhanden');
  return parseActionItems(await chatCompletion(llm, TASKS_PROMPT, trimmed, { json: true }));
}
