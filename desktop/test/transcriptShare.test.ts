import { describe, it, expect } from 'vitest';
import type { Session } from '../src/shared/types';
import {
  formatSlackMrkdwn,
  buildSlackWebhookBody,
  buildTeamsWebhookBody,
  formatEmailProtocol,
  formatSrt,
  formatVtt,
  formatSegmentsCsv,
  formatSessionJson,
} from '../src/shared/transcriptShare';

const mockSession: Session = {
  id: 'sess-1',
  title: 'Test Meeting',
  startedAt: 1700000000000,
  endedAt: 1700003600000,
  summary: {
    overview: 'Overview text here',
    keyPoints: [
      { topic: 'Topic A', points: ['Point 1', 'Point 2'] },
    ],
    actionItems: ['Do task one', 'Do task two'],
    generatedAt: 1700001000000,
  },
  segments: [
    {
      id: 'seg-1',
      channel: 'mic',
      startedAt: 1700000000000,
      endedAt: 1700000005000,
      text: 'Hello team',
      status: 'ok',
    },
    {
      id: 'seg-2',
      channel: 'system',
      startedAt: 1700000006000,
      endedAt: 1700000010000,
      text: 'Hi back',
      status: 'ok',
    },
  ],
};

describe('transcriptShare', () => {
  it('formatSlackMrkdwn handles scopes and done tasks', () => {
    const full = formatSlackMrkdwn(mockSession, 'full', new Set(['do task one']));
    expect(full).toContain('*Test Meeting*');
    expect(full).toContain('☑ Do task one');
    expect(full).toContain('☐ Do task two');

    const summaryOnly = formatSlackMrkdwn(mockSession, 'summary');
    expect(summaryOnly).toContain('*Zusammenfassung*');
    expect(summaryOnly).not.toContain('*Transkript*');

    const transcriptOnly = formatSlackMrkdwn(mockSession, 'transcript');
    expect(transcriptOnly).not.toContain('*Zusammenfassung*');
    expect(transcriptOnly).toContain('*Transkript*');
  });

  it('buildSlackWebhookBody returns header and section blocks', () => {
    const body = buildSlackWebhookBody(mockSession, 'full');
    expect(body).toHaveProperty('text');
    expect(body).toHaveProperty('blocks');
    const blocks = body.blocks as Array<{ type: string }>;
    expect(blocks.some((b) => b.type === 'header')).toBe(true);
    expect(blocks.some((b) => b.type === 'section')).toBe(true);
  });

  it('buildTeamsWebhookBody returns AdaptiveCard 1.4 attachment', () => {
    const body = buildTeamsWebhookBody(mockSession, 'full');
    expect(body.type).toBe('message');
    const attachments = body.attachments as Array<any>;
    expect(attachments.length).toBe(1);
    expect(attachments[0].contentType).toBe('application/vnd.microsoft.card.adaptive');
    expect(attachments[0].content.version).toBe('1.4');
  });

  it('formatEmailProtocol returns subject and body', () => {
    const email = formatEmailProtocol(mockSession, 'full', new Set(['do task one']));
    expect(email.subject).toContain('Meeting-Protokoll: Test Meeting');
    expect(email.body).toContain('ZUSAMMENFASSUNG');
    expect(email.body).toContain('  [x] Do task one');
    expect(email.body).toContain('  [ ] Do task two');
  });

  it('formatSrt and formatVtt format subtitles correctly', () => {
    const srt = formatSrt(mockSession);
    expect(srt).toContain('-->');
    expect(srt).toContain(',');
    expect(srt).toContain('[Ich]');

    const vtt = formatVtt(mockSession);
    expect(vtt.startsWith('WEBVTT')).toBe(true);
    expect(vtt).toContain('-->');
    expect(vtt).toContain('.');
    expect(vtt).toContain('<v Ich>');
  });

  it('formatSegmentsCsv and formatSessionJson output valid formats', () => {
    const csv = formatSegmentsCsv(mockSession);
    expect(csv).toContain('Uhrzeit,Offset_Sek,Dauer_Sek,Sprecher,Kanal,Text');
    expect(csv).toContain('Hello team');

    const jsonStr = formatSessionJson(mockSession);
    const parsed = JSON.parse(jsonStr);
    expect(parsed.title).toBe('Test Meeting');
    expect(parsed.segments.length).toBe(2);
  });
});
