// Gemeinsame Export-Formatierer für Bestellungen (CSV inkl. Artikelnummer), Transkript-Archiv,
// Aufgaben-Board (Markdown) und Notizen (Markdown).
import type { ParsedFields, TargetSystem, Transcript } from '../../../src/lib/types';
import { formatClock, formatDate } from './format';
import { TASK_STATUS_LABEL, TASK_STATUSES } from './tasks';
import type { Session, Task } from './types';
import { SPEAKER_LABEL } from './types';

const ORDER_TARGET_LABEL: Record<TargetSystem, string> = {
  shopware: 'Shopware',
  shopify: 'Shopify',
  tiktok_shop: 'TikTok Shop',
  hubspot: 'HubSpot',
  email: 'E-Mail',
  google_sheets: 'Google Sheets',
  csv: 'CSV',
};

const csvCell = (v: unknown): string => `"${String(v ?? '').replace(/"/g, '""')}"`;

export function buildDesktopOrderCsv(fields: ParsedFields): string {
  const header = [
    'Kunde',
    'Email',
    'Strasse',
    'PLZ',
    'Ort',
    'Produkt',
    'Artikelnummer',
    'Menge',
    'LieferEmpfaenger',
    'LieferStrasse',
    'LieferPLZ',
    'LieferOrt',
  ].join(',');
  const row = [
    fields.customerName,
    fields.customerEmail,
    fields.customerStreet || '',
    fields.customerZip || '',
    fields.customerCity || '',
    fields.productName,
    fields.productNumber || '',
    fields.quantity || 1,
    fields.deliveryName || '',
    fields.deliveryStreet || '',
    fields.deliveryZip || '',
    fields.deliveryCity || '',
  ]
    .map(csvCell)
    .join(',');
  return `${header}\n${row}`;
}

export function buildOrdersListCsv(items: Transcript[]): string {
  const header = [
    'Datum',
    'Status',
    'Zielsystem',
    'Kunde',
    'Email',
    'Strasse',
    'PLZ',
    'Ort',
    'Produkt',
    'Artikelnummer',
    'Menge',
    'LieferEmpfaenger',
    'LieferStrasse',
    'LieferPLZ',
    'LieferOrt',
    'Ergebnis',
  ].join(',');
  const rows = items.map((t) => {
    const f = t.fields;
    return [
      t.createdAt,
      t.status === 'sent' ? 'Gesendet' : 'Entwurf',
      t.sentTarget ? ORDER_TARGET_LABEL[t.sentTarget] : '',
      f.customerName,
      f.customerEmail,
      f.customerStreet || '',
      f.customerZip || '',
      f.customerCity || '',
      f.productName,
      f.productNumber || '',
      f.quantity || 1,
      f.deliveryName || '',
      f.deliveryStreet || '',
      f.deliveryZip || '',
      f.deliveryCity || '',
      t.resultInfo || '',
    ]
      .map(csvCell)
      .join(',');
  });
  return [header, ...rows].join('\n');
}

export function tasksToMarkdown(tasks: Task[]): string {
  const sections: string[] = ['# Aufgaben'];
  for (const status of TASK_STATUSES) {
    const col = tasks
      .filter((t) => t.status === status)
      .sort((a, b) => a.order - b.order);
    if (!col.length) continue;
    const lines = col.map((t) => {
      const box = status === 'done' ? '[x]' : '[ ]';
      const src = t.source ? ` _(Meeting: ${t.source.sessionTitle})_` : '';
      let line = `- ${box} ${t.title}${src}`;
      if (t.details?.trim()) {
        const quoted = t.details
          .trim()
          .split(/\r?\n/)
          .map((l) => `  > ${l}`)
          .join('\n');
        line += `\n${quoted}`;
      }
      return line;
    });
    sections.push(`## ${TASK_STATUS_LABEL[status]}\n\n${lines.join('\n')}`);
  }
  if (sections.length === 1) sections.push('_Keine Aufgaben vorhanden._');
  return `${sections.join('\n\n')}\n`;
}

export function noteToMarkdown(noteText: string): { filename: string; content: string } {
  const trimmed = noteText.trim();
  const firstLine = trimmed.split(/\r?\n/).find((l) => l.trim())?.trim() ?? '';
  const cleanTitle = firstLine
    .replace(/^#+\s*/, '')
    .replace(/[/\\:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
  const filename = `${cleanTitle || 'notiz'}.md`;
  const content = trimmed ? `${trimmed}\n` : '';
  return { filename, content };
}

export function sessionToNoteText(session: Session): string {
  const end = session.endedAt ?? session.segments.at(-1)?.endedAt ?? session.startedAt;
  const parts: string[] = [
    session.title,
    `${formatDate(session.startedAt)} · ${formatClock(session.startedAt).slice(0, 5)}–${formatClock(end).slice(0, 5)}`,
  ];

  if (session.summary) {
    parts.push(`Zusammenfassung\n${session.summary.overview}`);
    if (session.summary.keyPoints.length) {
      const kpText = session.summary.keyPoints
        .map((kp) => `${kp.topic}\n${kp.points.map((p) => `- ${p}`).join('\n')}`)
        .join('\n\n');
      parts.push(`Kernpunkte\n${kpText}`);
    }
    if (session.summary.actionItems.length) {
      parts.push(`To-dos\n${session.summary.actionItems.map((a) => `- ${a}`).join('\n')}`);
    }
  }

  const lines = session.segments
    .filter((s) => s.status === 'ok' && s.text.trim())
    .map((s) => `[${formatClock(s.startedAt)}] ${SPEAKER_LABEL[s.channel]}: ${s.text.trim()}`);
  if (lines.length) {
    parts.push(`Transkript\n${lines.join('\n')}`);
  }

  return parts.join('\n\n');
}
