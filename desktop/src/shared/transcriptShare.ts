// Plattformgerechte Export-Formatierer für Meeting-Transkripte:
// Slack (mrkdwn + Block Kit), Microsoft Teams (Text + Adaptive Card v1.4),
// E-Mail-Protokoll, SRT- & WebVTT-Untertitel, CSV-Sprechertabelle und JSON.
import { formatClock, formatDate } from './format';
import { computeMetrics } from './metrics';
import { taskKey } from './tasks';
import type { ExportScope, Segment, Session } from './types';
import { SPEAKER_LABEL } from './types';

const percent = (ratio: number) => `${Math.round(ratio * 100)} %`;
const pad2 = (n: number) => String(n).padStart(2, '0');
const pad3 = (n: number) => String(n).padStart(3, '0');

function timeRangeLabel(session: Session): string {
  const end = session.endedAt ?? session.segments.at(-1)?.endedAt ?? session.startedAt;
  return `${formatDate(session.startedAt)} · ${formatClock(session.startedAt).slice(0, 5)}–${formatClock(end).slice(0, 5)}`;
}

function okSegments(session: Session): Segment[] {
  return session.segments.filter((s) => s.status === 'ok' && s.text.trim());
}

function truncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1).trimEnd()}…`;
}

// ---------- Slack (mrkdwn + Block Kit) ----------
export function formatSlackMrkdwn(
  session: Session,
  scope: ExportScope = 'full',
  doneTaskKeys?: ReadonlySet<string>,
): string {
  const parts: string[] = [`*${session.title}*`, `_${timeRangeLabel(session)}_`];

  if (scope !== 'transcript' && session.summary) {
    parts.push(`*Zusammenfassung*\n${session.summary.overview}`);
    if (session.summary.keyPoints.length) {
      const kp = session.summary.keyPoints
        .map((g) => `*${g.topic}*\n${g.points.map((p) => `• ${p}`).join('\n')}`)
        .join('\n\n');
      parts.push(`*Kernpunkte*\n${kp}`);
    }
    if (session.summary.actionItems.length) {
      const todos = session.summary.actionItems
        .map((a) => `${doneTaskKeys?.has(taskKey(a)) ? '☑' : '☐'} ${a}`)
        .join('\n');
      parts.push(`*To-dos*\n${todos}`);
    }
  }

  const m = computeMetrics(session.segments);
  if (scope !== 'transcript' && m.wordCount.me + m.wordCount.them > 0) {
    parts.push(
      `*Gesprächsanteil:* ${SPEAKER_LABEL.mic} ${percent(m.talkRatio.me)} (${m.wordCount.me} Wörter) · ${SPEAKER_LABEL.system} ${percent(m.talkRatio.them)} (${m.wordCount.them} Wörter)`,
    );
  }

  if (scope !== 'summary') {
    const segs = okSegments(session);
    if (segs.length) {
      const lines = segs.map(
        (s) => `\`${formatClock(s.startedAt)}\` *${SPEAKER_LABEL[s.channel]}:* ${s.text.trim()}`,
      );
      parts.push(`*Transkript*\n${lines.join('\n')}`);
    }
  }

  return parts.join('\n\n');
}

export function buildSlackWebhookBody(
  session: Session,
  scope: ExportScope = 'full',
  doneTaskKeys?: ReadonlySet<string>,
): Record<string, unknown> {
  const fallbackText = truncate(formatSlackMrkdwn(session, scope, doneTaskKeys), 3500);
  const blocks: Record<string, unknown>[] = [
    {
      type: 'header',
      text: { type: 'plain_text', text: truncate(session.title, 145) },
    },
    {
      type: 'context',
      elements: [{ type: 'mrkdwn', text: `${timeRangeLabel(session)} · VoiceData Desktop` }],
    },
  ];

  if (scope !== 'transcript' && session.summary) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: truncate(`*Zusammenfassung*\n${session.summary.overview}`, 2900),
      },
    });
    if (session.summary.keyPoints.length) {
      const kp = session.summary.keyPoints
        .map((g) => `*${g.topic}*\n${g.points.map((p) => `• ${p}`).join('\n')}`)
        .join('\n\n');
      blocks.push({
        type: 'section',
        text: { type: 'mrkdwn', text: truncate(`*Kernpunkte*\n${kp}`, 2900) },
      });
    }
    if (session.summary.actionItems.length) {
      const todos = session.summary.actionItems
        .map((a) => `${doneTaskKeys?.has(taskKey(a)) ? '☑' : '☐'} ${a}`)
        .join('\n');
      blocks.push({
        type: 'section',
        text: { type: 'mrkdwn', text: truncate(`*To-dos*\n${todos}`, 2900) },
      });
    }
  }

  if (scope !== 'summary') {
    const segs = okSegments(session);
    if (segs.length) {
      const transcriptLines = segs
        .map((s) => `\`${formatClock(s.startedAt)}\` *${SPEAKER_LABEL[s.channel]}:* ${s.text.trim()}`)
        .join('\n');
      blocks.push({ type: 'divider' });
      blocks.push({
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: truncate(`*Transkript*\n${transcriptLines}`, 2900),
        },
      });
    }
  }

  return { text: fallbackText, blocks };
}

// ---------- Microsoft Teams (Text + Adaptive Card v1.4) ----------
export function formatTeamsText(
  session: Session,
  scope: ExportScope = 'full',
  doneTaskKeys?: ReadonlySet<string>,
): string {
  const parts: string[] = [`**${session.title}**`, `_${timeRangeLabel(session)}_`];

  if (scope !== 'transcript' && session.summary) {
    parts.push(`**Zusammenfassung**\n${session.summary.overview}`);
    if (session.summary.keyPoints.length) {
      const kp = session.summary.keyPoints
        .map((g) => `**${g.topic}**\n${g.points.map((p) => `- ${p}`).join('\n')}`)
        .join('\n\n');
      parts.push(`**Kernpunkte**\n${kp}`);
    }
    if (session.summary.actionItems.length) {
      const todos = session.summary.actionItems
        .map((a) => `- [${doneTaskKeys?.has(taskKey(a)) ? 'x' : ' '}] ${a}`)
        .join('\n');
      parts.push(`**To-dos**\n${todos}`);
    }
  }

  if (scope !== 'summary') {
    const segs = okSegments(session);
    if (segs.length) {
      const lines = segs.map(
        (s) => `[${formatClock(s.startedAt)}] **${SPEAKER_LABEL[s.channel]}:** ${s.text.trim()}`,
      );
      parts.push(`**Transkript**\n${lines.join('\n\n')}`);
    }
  }

  return parts.join('\n\n');
}

export function buildTeamsWebhookBody(
  session: Session,
  scope: ExportScope = 'full',
  doneTaskKeys?: ReadonlySet<string>,
): Record<string, unknown> {
  const body: Record<string, unknown>[] = [
    {
      type: 'TextBlock',
      text: session.title,
      weight: 'Bolder',
      size: 'Large',
      wrap: true,
    },
    {
      type: 'TextBlock',
      text: `${timeRangeLabel(session)} · VoiceData Desktop`,
      isSubtle: true,
      spacing: 'None',
      wrap: true,
    },
  ];

  if (scope !== 'transcript' && session.summary) {
    body.push({
      type: 'TextBlock',
      text: `**Zusammenfassung**\n\n${session.summary.overview}`,
      wrap: true,
      spacing: 'Medium',
    });
    if (session.summary.keyPoints.length) {
      const kp = session.summary.keyPoints
        .map((g) => `**${g.topic}**\n${g.points.map((p) => `- ${p}`).join('\n')}`)
        .join('\n\n');
      body.push({
        type: 'TextBlock',
        text: truncate(`**Kernpunkte**\n\n${kp}`, 4000),
        wrap: true,
        spacing: 'Medium',
      });
    }
    if (session.summary.actionItems.length) {
      const todos = session.summary.actionItems
        .map((a) => `${doneTaskKeys?.has(taskKey(a)) ? '☑' : '☐'} ${a}`)
        .join('\n\n');
      body.push({
        type: 'TextBlock',
        text: truncate(`**To-dos**\n\n${todos}`, 3000),
        wrap: true,
        spacing: 'Medium',
      });
    }
  }

  if (scope !== 'summary') {
    const segs = okSegments(session);
    if (segs.length) {
      const lines = segs
        .map((s) => `[${formatClock(s.startedAt)}] **${SPEAKER_LABEL[s.channel]}:** ${s.text.trim()}`)
        .join('\n\n');
      body.push({
        type: 'TextBlock',
        text: truncate(`**Transkript**\n\n${lines}`, 8000),
        wrap: true,
        separator: true,
        spacing: 'Medium',
      });
    }
  }

  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body,
        },
      },
    ],
  };
}

// ---------- E-Mail-Protokoll ----------
export function formatEmailProtocol(
  session: Session,
  scope: ExportScope = 'full',
  doneTaskKeys?: ReadonlySet<string>,
): { subject: string; body: string } {
  const subject = `Meeting-Protokoll: ${session.title} (${formatDate(session.startedAt)})`;
  const parts: string[] = [session.title, timeRangeLabel(session)];

  if (scope !== 'transcript' && session.summary) {
    parts.push(`ZUSAMMENFASSUNG\n${session.summary.overview}`);
    if (session.summary.keyPoints.length) {
      const kp = session.summary.keyPoints
        .map((g) => `${g.topic}:\n${g.points.map((p) => `  - ${p}`).join('\n')}`)
        .join('\n\n');
      parts.push(`KERNPUNKTE\n${kp}`);
    }
    if (session.summary.actionItems.length) {
      const todos = session.summary.actionItems
        .map((a) => `  [${doneTaskKeys?.has(taskKey(a)) ? 'x' : ' '}] ${a}`)
        .join('\n');
      parts.push(`TO-DOS\n${todos}`);
    }
  }

  if (scope !== 'summary') {
    const segs = okSegments(session);
    if (segs.length) {
      const lines = segs.map(
        (s) => `[${formatClock(s.startedAt)}] ${SPEAKER_LABEL[s.channel]}: ${s.text.trim()}`,
      );
      parts.push(`TRANSKRIPT\n${lines.join('\n')}`);
    }
  }

  return { subject, body: parts.join('\n\n') };
}

// ---------- SRT & WebVTT Untertitel ----------
function formatOffsetTime(ms: number, sep: ',' | '.'): string {
  const clamped = Math.max(0, Math.round(ms));
  const hrs = Math.floor(clamped / 3_600_000);
  const mins = Math.floor((clamped % 3_600_000) / 60_000);
  const secs = Math.floor((clamped % 60_000) / 1000);
  const millis = clamped % 1000;
  return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)}${sep}${pad3(millis)}`;
}

export function formatSrt(session: Session): string {
  const segs = okSegments(session);
  return segs
    .map((s, idx) => {
      const relStart = Math.max(0, s.startedAt - session.startedAt);
      const relEnd = Math.max(relStart + 500, s.endedAt - session.startedAt);
      return `${idx + 1}\n${formatOffsetTime(relStart, ',')} --> ${formatOffsetTime(relEnd, ',')}\n[${SPEAKER_LABEL[s.channel]}] ${s.text.trim()}`;
    })
    .join('\n\n')
    .concat(segs.length ? '\n' : '');
}

export function formatVtt(session: Session): string {
  const segs = okSegments(session);
  const cues = segs.map((s) => {
    const relStart = Math.max(0, s.startedAt - session.startedAt);
    const relEnd = Math.max(relStart + 500, s.endedAt - session.startedAt);
    return `${formatOffsetTime(relStart, '.')} --> ${formatOffsetTime(relEnd, '.')}\n<v ${SPEAKER_LABEL[s.channel]}>${s.text.trim()}`;
  });
  return cues.length ? `WEBVTT\n\n${cues.join('\n\n')}\n` : 'WEBVTT\n';
}

// ---------- CSV & JSON ----------
const csvCell = (v: unknown): string => `"${String(v ?? '').replace(/"/g, '""')}"`;

export function formatSegmentsCsv(session: Session): string {
  const header = 'Uhrzeit,Offset_Sek,Dauer_Sek,Sprecher,Kanal,Text';
  const rows = okSegments(session).map((s) => {
    const offsetSec = Math.max(0, Math.round((s.startedAt - session.startedAt) / 100) / 10);
    const durSec = Math.max(0.1, Math.round((s.endedAt - s.startedAt) / 100) / 10);
    return [
      formatClock(s.startedAt),
      offsetSec,
      durSec,
      SPEAKER_LABEL[s.channel],
      s.channel,
      s.text.trim(),
    ]
      .map(csvCell)
      .join(',');
  });
  return [header, ...rows].join('\n');
}

export function formatSessionJson(session: Session): string {
  const m = computeMetrics(session.segments);
  return `${JSON.stringify(
    {
      id: session.id,
      title: session.title,
      startedAt: new Date(session.startedAt).toISOString(),
      endedAt: session.endedAt ? new Date(session.endedAt).toISOString() : null,
      summary: session.summary ?? null,
      metrics: m,
      segments: okSegments(session).map((s) => ({
        id: s.id,
        speaker: SPEAKER_LABEL[s.channel],
        channel: s.channel,
        startedAt: new Date(s.startedAt).toISOString(),
        endedAt: new Date(s.endedAt).toISOString(),
        offsetMs: Math.max(0, s.startedAt - session.startedAt),
        text: s.text.trim(),
      })),
    },
    null,
    2,
  )}\n`;
}
