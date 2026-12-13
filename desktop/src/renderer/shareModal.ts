import type { Session, Settings, ExportScope } from '../shared/types';
import {
  formatSlackMrkdwn,
  formatTeamsText,
  formatEmailProtocol,
  formatSrt,
  formatVtt,
  formatSegmentsCsv,
  formatSessionJson,
} from '../shared/transcriptShare';
import { showBanner, vd } from './dom';
import { setButtonContent } from './icons';

export function openShareModal(
  session: Session,
  settings: Settings,
  doneTaskKeys: ReadonlySet<string>,
  onOpenSettings: () => void,
): void {
  let existing = document.getElementById('share-modal') as HTMLDialogElement | null;
  if (existing) {
    existing.remove();
  }

  const dialog = document.createElement('dialog');
  dialog.id = 'share-modal';
  dialog.className = 'modal share-modal';

  let currentScope: ExportScope = 'full';
  let previewText = formatSlackMrkdwn(session, currentScope, doneTaskKeys);

  const render = () => {
    dialog.innerHTML = '';

    const h2 = document.createElement('h2');
    h2.textContent = 'Teilen & Exportieren';
    dialog.appendChild(h2);

    const bodyDiv = document.createElement('div');
    bodyDiv.className = 'modal-body';

    // Scope bar
    const scopeBar = document.createElement('div');
    scopeBar.className = 'share-scope-bar';
    const scopeLabel = document.createElement('span');
    scopeLabel.className = 'field-caption';
    scopeLabel.textContent = 'Inhalt';
    scopeBar.appendChild(scopeLabel);

    const chipsDiv = document.createElement('div');
    chipsDiv.className = 'chips';

    const scopes: { label: string; value: ExportScope; disabled?: boolean }[] = [
      { label: 'Komplett', value: 'full' },
      { label: 'Nur Zusammenfassung & To-dos', value: 'summary', disabled: !session.summary },
      { label: 'Nur Transkript', value: 'transcript' },
    ];

    scopes.forEach((s) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `chip ${currentScope === s.value ? 'active' : ''}`;
      if (s.disabled) {
        chip.disabled = true;
        chip.style.opacity = '0.5';
      }
      chip.textContent = s.label;
      chip.addEventListener('click', () => {
        if (!s.disabled) {
          currentScope = s.value;
          previewText = formatSlackMrkdwn(session, currentScope, doneTaskKeys);
          render();
        }
      });
      chipsDiv.appendChild(chip);
    });
    scopeBar.appendChild(chipsDiv);
    bodyDiv.appendChild(scopeBar);

    // Grid of 6 cards
    const gridDiv = document.createElement('div');
    gridDiv.className = 'share-grid';

    // 1. Slack
    const slackCard = document.createElement('div');
    slackCard.className = 'share-card';
    const slackTitle = document.createElement('div');
    slackTitle.className = 'share-card-title';
    slackTitle.textContent = 'Slack';
    const slackSub = document.createElement('div');
    slackSub.className = 'share-card-sub';
    slackSub.textContent = 'Slack-mrkdwn für Kanäle & Direktnachrichten oder Direkt-Push per Webhook';
    const slackActions = document.createElement('div');
    slackActions.className = 'share-card-actions';

    const slackCopyBtn = document.createElement('button');
    slackCopyBtn.type = 'button';
    setButtonContent(slackCopyBtn, 'copy', 'Für Slack kopieren');
    slackCopyBtn.addEventListener('click', async () => {
      const text = formatSlackMrkdwn(session, currentScope, doneTaskKeys);
      previewText = text;
      updatePreviewEl();
      await vd.copyText(text);
      showBanner('Für Slack in die Zwischenablage kopiert', 'success');
    });
    slackActions.appendChild(slackCopyBtn);

    const slackSendBtn = document.createElement('button');
    slackSendBtn.type = 'button';
    const hasSlackWebhook = Boolean(settings.slackWebhookUrl?.trim());
    slackSendBtn.className = hasSlackWebhook ? 'primary' : '';
    setButtonContent(slackSendBtn, hasSlackWebhook ? 'send' : 'sliders', hasSlackWebhook ? 'An Slack senden' : 'Webhook einrichten');
    slackSendBtn.addEventListener('click', async () => {
      if (!hasSlackWebhook) {
        dialog.close();
        onOpenSettings();
        return;
      }
      const r = await vd.sendSessionShare(session.id, 'slack', currentScope);
      showBanner(r.ok ? 'An Slack-Kanal gesendet' : `Slack: ${r.error}`, r.ok ? 'success' : 'error');
    });
    slackActions.appendChild(slackSendBtn);

    slackCard.appendChild(slackTitle);
    slackCard.appendChild(slackSub);
    slackCard.appendChild(slackActions);
    gridDiv.appendChild(slackCard);

    // 2. Microsoft Teams
    const teamsCard = document.createElement('div');
    teamsCard.className = 'share-card';
    const teamsTitle = document.createElement('div');
    teamsTitle.className = 'share-card-title';
    teamsTitle.textContent = 'Microsoft Teams';
    const teamsSub = document.createElement('div');
    teamsSub.className = 'share-card-sub';
    teamsSub.textContent = 'Teams-Formatierung zum Einfügen oder Adaptive Card per Teams-Workflow';
    const teamsActions = document.createElement('div');
    teamsActions.className = 'share-card-actions';

    const teamsCopyBtn = document.createElement('button');
    teamsCopyBtn.type = 'button';
    setButtonContent(teamsCopyBtn, 'copy', 'Für Teams kopieren');
    teamsCopyBtn.addEventListener('click', async () => {
      const text = formatTeamsText(session, currentScope, doneTaskKeys);
      previewText = text;
      updatePreviewEl();
      await vd.copyText(text);
      showBanner('Für Microsoft Teams kopiert', 'success');
    });
    teamsActions.appendChild(teamsCopyBtn);

    const teamsSendBtn = document.createElement('button');
    teamsSendBtn.type = 'button';
    const hasTeamsWebhook = Boolean(settings.teamsWebhookUrl?.trim());
    teamsSendBtn.className = hasTeamsWebhook ? 'primary' : '';
    setButtonContent(teamsSendBtn, hasTeamsWebhook ? 'send' : 'sliders', hasTeamsWebhook ? 'An Teams senden' : 'Webhook einrichten');
    teamsSendBtn.addEventListener('click', async () => {
      if (!hasTeamsWebhook) {
        dialog.close();
        onOpenSettings();
        return;
      }
      const r = await vd.sendSessionShare(session.id, 'teams', currentScope);
      showBanner(r.ok ? 'An Microsoft Teams gesendet' : `Teams: ${r.error}`, r.ok ? 'success' : 'error');
    });
    teamsActions.appendChild(teamsSendBtn);

    teamsCard.appendChild(teamsTitle);
    teamsCard.appendChild(teamsSub);
    teamsCard.appendChild(teamsActions);
    gridDiv.appendChild(teamsCard);

    // 3. E-Mail-Protokoll
    const emailCard = document.createElement('div');
    emailCard.className = 'share-card';
    const emailTitle = document.createElement('div');
    emailTitle.className = 'share-card-title';
    emailTitle.textContent = 'E-Mail-Protokoll';
    const emailSub = document.createElement('div');
    emailSub.className = 'share-card-sub';
    emailSub.textContent = 'Übersichtliches Besprechungsprotokoll für Apple Mail, Outlook & Gmail';
    const emailActions = document.createElement('div');
    emailActions.className = 'share-card-actions';

    const emailOpenBtn = document.createElement('button');
    emailOpenBtn.type = 'button';
    setButtonContent(emailOpenBtn, 'mail', 'E-Mail öffnen');
    emailOpenBtn.addEventListener('click', async () => {
      const protocol = formatEmailProtocol(session, currentScope, doneTaskKeys);
      previewText = protocol.body;
      updatePreviewEl();
      const mailtoUrl = `mailto:?subject=${encodeURIComponent(protocol.subject)}&body=${encodeURIComponent(protocol.body)}`;
      await vd.openExternal(mailtoUrl);
    });
    emailActions.appendChild(emailOpenBtn);

    const emailCopyBtn = document.createElement('button');
    emailCopyBtn.type = 'button';
    setButtonContent(emailCopyBtn, 'copy', 'Text kopieren');
    emailCopyBtn.addEventListener('click', async () => {
      const protocol = formatEmailProtocol(session, currentScope, doneTaskKeys);
      previewText = protocol.body;
      updatePreviewEl();
      await vd.copyText(protocol.body);
      showBanner('E-Mail-Protokoll in die Zwischenablage kopiert', 'success');
    });
    emailActions.appendChild(emailCopyBtn);

    emailCard.appendChild(emailTitle);
    emailCard.appendChild(emailSub);
    emailCard.appendChild(emailActions);
    gridDiv.appendChild(emailCard);

    // 4. Notion, Obsidian & Confluence (Markdown)
    const mdCard = document.createElement('div');
    mdCard.className = 'share-card';
    const mdTitle = document.createElement('div');
    mdTitle.className = 'share-card-title';
    mdTitle.textContent = 'Notion, Obsidian & Confluence (Markdown)';
    const mdSub = document.createElement('div');
    mdSub.className = 'share-card-sub';
    mdSub.textContent = 'Strukturiertes Markdown mit Checklisten und Gesprächsstatistik';
    const mdActions = document.createElement('div');
    mdActions.className = 'share-card-actions';

    const mdCopyBtn = document.createElement('button');
    mdCopyBtn.type = 'button';
    setButtonContent(mdCopyBtn, 'copy', 'Markdown kopieren');
    mdCopyBtn.addEventListener('click', async () => {
      await vd.copySession(session.id);
      showBanner('Markdown kopiert', 'success');
    });
    mdActions.appendChild(mdCopyBtn);

    const mdSaveBtn = document.createElement('button');
    mdSaveBtn.type = 'button';
    setButtonContent(mdSaveBtn, 'download', '.md speichern');
    mdSaveBtn.addEventListener('click', async () => {
      await vd.exportSession(session.id);
    });
    mdActions.appendChild(mdSaveBtn);

    mdCard.appendChild(mdTitle);
    mdCard.appendChild(mdSub);
    mdCard.appendChild(mdActions);
    gridDiv.appendChild(mdCard);

    // 5. Video-Untertitel (SRT & WebVTT)
    const subCard = document.createElement('div');
    subCard.className = 'share-card';
    const subTitle = document.createElement('div');
    subTitle.className = 'share-card-title';
    subTitle.textContent = 'Video-Untertitel (SRT & WebVTT)';
    const subSub = document.createElement('div');
    subSub.className = 'share-card-sub';
    subSub.textContent = 'Zeitcodierte Sprecher-Untertitel für Premiere, Final Cut, DaVinci & Loom';
    const subActions = document.createElement('div');
    subActions.className = 'share-card-actions';

    const srtBtn = document.createElement('button');
    srtBtn.type = 'button';
    setButtonContent(srtBtn, 'download', '.srt speichern');
    srtBtn.addEventListener('click', async () => {
      const srt = formatSrt(session);
      await vd.saveTextFile(`${session.title || 'session'}.srt`, srt);
    });
    subActions.appendChild(srtBtn);

    const vttBtn = document.createElement('button');
    vttBtn.type = 'button';
    setButtonContent(vttBtn, 'download', '.vtt speichern');
    vttBtn.addEventListener('click', async () => {
      const vtt = formatVtt(session);
      await vd.saveTextFile(`${session.title || 'session'}.vtt`, vtt);
    });
    subActions.appendChild(vttBtn);

    subCard.appendChild(subTitle);
    subCard.appendChild(subSub);
    subCard.appendChild(subActions);
    gridDiv.appendChild(subCard);

    // 6. Tabellen & Daten-Archiv (CSV & JSON)
    const dataCard = document.createElement('div');
    dataCard.className = 'share-card';
    const dataTitle = document.createElement('div');
    dataTitle.className = 'share-card-title';
    dataTitle.textContent = 'Tabellen & Daten-Archiv (CSV & JSON)';
    const dataSub = document.createElement('div');
    dataSub.className = 'share-card-sub';
    dataSub.textContent = 'Sprecher-Zeitstempel für Excel/Sheets oder vollständiges JSON für BI & Skripte';
    const dataActions = document.createElement('div');
    dataActions.className = 'share-card-actions';

    const csvBtn = document.createElement('button');
    csvBtn.type = 'button';
    setButtonContent(csvBtn, 'download', '.csv speichern');
    csvBtn.addEventListener('click', async () => {
      const csv = formatSegmentsCsv(session);
      await vd.saveTextFile(`${session.title || 'session'}.csv`, csv);
    });
    dataActions.appendChild(csvBtn);

    const jsonBtn = document.createElement('button');
    jsonBtn.type = 'button';
    setButtonContent(jsonBtn, 'download', '.json speichern');
    jsonBtn.addEventListener('click', async () => {
      const json = formatSessionJson(session);
      await vd.saveTextFile(`${session.title || 'session'}.json`, json);
    });
    dataActions.appendChild(jsonBtn);

    dataCard.appendChild(dataTitle);
    dataCard.appendChild(dataSub);
    dataCard.appendChild(dataActions);
    gridDiv.appendChild(dataCard);

    bodyDiv.appendChild(gridDiv);

    // Live preview
    const detailsEl = document.createElement('details');
    detailsEl.open = true;
    const summaryEl = document.createElement('summary');
    summaryEl.className = 'muted';
    summaryEl.textContent = 'Vorschau (Slack / Teams / E-Mail)';
    detailsEl.appendChild(summaryEl);

    const preEl = document.createElement('pre');
    preEl.id = 'share-preview-box-el';
    preEl.className = 'share-preview-box';
    preEl.textContent = previewText;
    detailsEl.appendChild(preEl);

    bodyDiv.appendChild(detailsEl);
    dialog.appendChild(bodyDiv);

    // Footer actions
    const footerActions = document.createElement('div');
    footerActions.className = 'actions';
    footerActions.style.justifyContent = 'flex-end';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = 'Schließen';
    closeBtn.addEventListener('click', () => dialog.close());
    footerActions.appendChild(closeBtn);
    dialog.appendChild(footerActions);

    if (!dialog.isConnected) {
      document.body.appendChild(dialog);
    }
  };

  const updatePreviewEl = () => {
    const pre = document.getElementById('share-preview-box-el');
    if (pre) {
      pre.textContent = previewText;
    }
  };

  dialog.addEventListener('close', () => dialog.remove());
  render();
  dialog.showModal();
}
