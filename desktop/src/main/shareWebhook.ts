// Direkt-Versand eines Meeting-Protokolls / Transkripts an Slack (Incoming Webhook / Block Kit)
// oder Microsoft Teams (Workflows / Incoming Webhook / Adaptive Card v1.4).
import { fetchWithRetry } from '../../../src/lib/http';
import { buildSlackWebhookBody, buildTeamsWebhookBody } from '../shared/transcriptShare';
import type { ExportScope, Session, ShareChannel, WebhookResult } from '../shared/types';
import { validateWebhookUrl } from './webhook';

export async function sendShareWebhook(
  channel: ShareChannel,
  rawUrl: string,
  session: Session,
  scope: ExportScope = 'full',
  doneTaskKeys?: ReadonlySet<string>,
): Promise<WebhookResult> {
  const sentAt = Date.now();
  if (!rawUrl.trim()) {
    return {
      sentAt,
      ok: false,
      error:
        channel === 'slack'
          ? 'Keine Slack-Webhook-URL in den Einstellungen hinterlegt'
          : 'Keine Microsoft-Teams-Webhook-URL in den Einstellungen hinterlegt',
    };
  }
  try {
    const url = validateWebhookUrl(rawUrl);
    const body =
      channel === 'slack'
        ? buildSlackWebhookBody(session, scope, doneTaskKeys)
        : buildTeamsWebhookBody(session, scope, doneTaskKeys);
    const res = await fetchWithRetry(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'VoiceData-Desktop/1.1',
        },
        body: JSON.stringify(body),
      },
      { timeoutMs: 25_000, retries: 0 },
    );
    return res.ok
      ? { sentAt, ok: true, status: res.status }
      : {
          sentAt,
          ok: false,
          status: res.status,
          error: `HTTP ${res.status} ${res.statusText}`.trim(),
        };
  } catch (e) {
    return { sentAt, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function sendTestShareWebhook(
  channel: ShareChannel,
  rawUrl: string,
): Promise<WebhookResult> {
  const now = Date.now();
  const sample: Session = {
    id: 'test-share',
    title: 'VoiceData Test-Meeting',
    startedAt: now - 120_000,
    endedAt: now,
    summary: {
      overview: 'Kurzer Verbindungstest aus VoiceData Desktop für das Teilen von Meeting-Protokollen.',
      keyPoints: [{ topic: 'Integration', points: ['Webhook-Verbindung erfolgreich eingerichtet.'] }],
      actionItems: ['Nächstes Meeting direkt aus VoiceData teilen'],
      generatedAt: now,
    },
    segments: [
      {
        id: 'seg-1',
        channel: 'mic',
        startedAt: now - 90_000,
        endedAt: now - 84_000,
        voicedMs: 5000,
        text: 'Dies ist eine Testnachricht aus VoiceData Desktop.',
        status: 'ok',
      },
    ],
  };
  return sendShareWebhook(channel, rawUrl, sample, 'summary');
}
