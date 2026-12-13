// Bestellung & Transkripte – die Funktionen der Mobil-App auf dem Desktop:
import { emptyFields, TARGET_LABELS } from '../../../src/lib/types';
import { buildOrdersListCsv } from '../shared/exports';
import type {
  CatalogProduct,
  CatalogShop,
  HubspotPreview,
  ParsedFields,
  PreviewData,
  ShopPreview,
  TargetSystem,
  TextPreview,
  Transcript,
} from '../../../src/lib/types';
import type { View } from './dom';
import { $, button, el, errorMessage, hideBanner, showBanner, vd } from './dom';
import { scanDialog, textDialog, enableImportDrop } from './import';
import { icon, setButtonContent } from './icons';
import { MAX_MEMO_MS, MemoRecorder } from './memo';

const formatEuro = (v: number) =>
  `${v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

const TARGETS: TargetSystem[] = [
  'shopware',
  'shopify',
  'tiktok_shop',
  'hubspot',
  'email',
  'google_sheets',
  'csv',
];
const CATALOG_SHOPS: TargetSystem[] = ['shopware', 'shopify', 'tiktok_shop'];

const TEXT_FIELDS = [
  'customerName',
  'customerEmail',
  'customerStreet',
  'customerZip',
  'customerCity',
  'productName',
  'productNumber',
  'deliveryName',
  'deliveryStreet',
  'deliveryZip',
  'deliveryCity',
] as const;

let target: TargetSystem = 'shopware';
let transcriptId: string | null = null;
let navigate: (view: View) => void = () => {};
const memo = new MemoRecorder();
let memoTimer: number | undefined;

const input = (name: string) => $<HTMLInputElement>(`f-${name}`);

function getFields(): ParsedFields {
  const f = emptyFields();
  for (const k of TEXT_FIELDS) f[k] = input(k).value.trim();
  f.quantity = Math.max(1, parseInt(input('quantity').value, 10) || 1);
  return f;
}

function setFields(f: ParsedFields): void {
  for (const k of TEXT_FIELDS) input(k).value = f[k] || '';
  input('quantity').value = String(f.quantity || 1);
}

function message(kind: 'info' | 'success' | 'error', text: string): void {
  const box = $('order-message');
  box.className = `message ${kind}`;
  box.textContent = text;
}

function clearMessage(): void {
  $('order-message').className = 'message hidden';
}

function show(part: 'editor' | 'preview' | 'none'): void {
  $('order-editor').classList.toggle('hidden', part !== 'editor');
  $('order-preview').classList.toggle('hidden', part !== 'preview');
}

function renderTargets(): void {
  $('target-buttons').replaceChildren(
    ...TARGETS.map((t) =>
      button(
        TARGET_LABELS[t],
        () => {
          target = t;
          renderTargets();
          $('product-suggestions').classList.add('hidden');
        },
        t === target ? 'chip active' : 'chip',
      ),
    ),
  );
  $('product-search-open').classList.toggle('hidden', !CATALOG_SHOPS.includes(target));
}

export function openOrder(t: Transcript): void {
  transcriptId = t.id;
  setFields(t.fields);
  $('order-transcript').textContent = t.transcriptText;
  renderTargets();
  show('editor');
  navigate('order');
}

export async function openOrderFromText(text: string): Promise<void> {
  navigate('order');
  message('info', 'Extrahiere Bestelldaten…');
  try {
    openOrder(await vd.orderFromText(text));
    clearMessage();
  } catch (e) {
    message('error', `Fehler bei der Verarbeitung: ${errorMessage(e)}`);
  }
}

export async function importOrders(texts: string[]): Promise<void> {
  if (texts.length === 1) {
    await openOrderFromText(texts[0]);
  } else if (texts.length > 1) {
    navigate('orders');
    showBanner('Verarbeite Bestellungen…', 'progress');
    let successCount = 0;
    let errorCount = 0;
    for (const text of texts) {
      try {
        await vd.orderFromText(text);
        successCount++;
      } catch {
        errorCount++;
      }
    }
    hideBanner();
    await renderOrdersList();
    if (errorCount === 0) {
      showBanner(`${successCount} Bestellungen erfolgreich importiert`, 'success');
    } else {
      showBanner(`${successCount} importiert, ${errorCount} fehlgeschlagen`, 'error');
    }
  }
}

function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

async function toggleMemo(): Promise<void> {
  const btn = $<HTMLButtonElement>('memo-toggle');
  if (!memo.recording) {
    try {
      await memo.start(
        () => {
          message('info', 'Die Aufnahme wurde nach 5 Minuten automatisch gestoppt');
          void toggleMemo();
        },
        (level) => {
          $('meter-memo-fill').style.transform = `scaleX(${level.toFixed(3)})`;
        },
      );
      setButtonContent(btn, 'square', 'Diktat beenden');
      btn.classList.add('on');
      $('memo-status').textContent = 'Aufnahme läuft';
      const started = Date.now();
      window.clearInterval(memoTimer);
      memoTimer = window.setInterval(() => {
        const ms = Date.now() - started;
        $('memo-timer').textContent = `${formatDuration(ms)} / 05:00`;
        if (ms >= MAX_MEMO_MS) void toggleMemo();
      }, 250);
    } catch (e) {
      message('error', `Mikrofon-Zugriff fehlgeschlagen: ${errorMessage(e)}`);
    }
  } else {
    window.clearInterval(memoTimer);
    btn.textContent = 'Verarbeite Aufnahme…';
    btn.disabled = true;
    message('info', 'Transkribiere und extrahiere Bestelldaten…');
    try {
      const pcm = await memo.stop();
      if (pcm.length === 0) {
        message('info', 'Aufnahme war leer');
      } else {
        openOrder(await vd.orderFromAudio(pcm));
        clearMessage();
      }
    } catch (e) {
      message('error', `Verarbeitung fehlgeschlagen: ${errorMessage(e)}`);
    } finally {
      btn.disabled = false;
      setButtonContent(btn, 'mic', 'Diktat starten');
      btn.classList.remove('on');
      $('memo-status').textContent = 'Bereit zur Aufnahme';
      $('meter-memo-fill').style.transform = 'scaleX(0)';
      $('memo-timer').textContent = '00:00 / 05:00';
    }
  }
}

async function suggest(q: string): Promise<void> {
  const box = $('product-suggestions');
  if (!CATALOG_SHOPS.includes(target) || q.length < 2) {
    box.classList.add('hidden');
    return;
  }
  try {
    const items = await vd.searchCatalog(target as CatalogShop, q, 10);
    if (items.length === 0) {
      box.classList.add('hidden');
      return;
    }
    box.replaceChildren(
      ...items.map((prod) => {
        const row = el('div', undefined, 'suggestion-item');
        row.append(
          el('div', prod.name, 'title'),
          el('div', `${prod.number} · ${formatEuro(prod.priceGross)}`, 'muted'),
        );
        row.addEventListener('click', () => {
          input('productName').value = prod.name;
          input('productNumber').value = prod.number;
          box.classList.add('hidden');
        });
        return row;
      }),
    );
    box.classList.remove('hidden');
  } catch {
    box.classList.add('hidden');
  }
}

async function runProductSearch(): Promise<void> {
  const q = $<HTMLInputElement>('product-search-query').value.trim();
  const list = $('product-search-results');
  if (!CATALOG_SHOPS.includes(target) || q.length < 2) {
    list.replaceChildren();
    return;
  }
  try {
    const items = await vd.searchCatalog(target as CatalogShop, q, 20);
    list.replaceChildren(
      ...items.map((prod) => {
        const row = el('div', undefined, 'suggestion-item');
        row.append(
          el('div', prod.name, 'title'),
          el('div', `${prod.number} · ${formatEuro(prod.priceGross)}`, 'muted'),
        );
        row.addEventListener('click', () => {
          input('productName').value = prod.name;
          input('productNumber').value = prod.number;
          $('product-search').classList.add('hidden');
          $('product-suggestions').classList.add('hidden');
        });
        return row;
      }),
    );
  } catch {
    list.replaceChildren();
  }
}

function renderPreview(fields: ParsedFields, preview: PreviewData): void {
  $('preview-title').textContent = `Vorschau · ${TARGET_LABELS[target]}`;
  const body = $('preview-body');
  const actions = $('preview-actions');
  body.replaceChildren();
  actions.replaceChildren();

  const markLocalSent = async (t: TargetSystem, info: string) => {
    if (!transcriptId) return;
    await vd.markOrderSent(transcriptId, t, info);
    await renderOrdersList();
  };

  if (preview.type === 'hubspot_preview') {
    const c = preview.contact;
    const contactInfo = [
      c.name,
      c.email,
      c.isNew ? 'Neuer Kontakt' : `Bestehender Kontakt (${c.id})`,
    ].join(' · ');
    body.append(
      el('h3', 'Kontakt'),
      el('p', contactInfo),
      el('h3', 'Deal'),
      el('p', `${preview.dealName} (${preview.amount !== null ? formatEuro(preview.amount) : 'Kein Betrag'})`),
    );
    const confirm = button(
      'In HubSpot anlegen',
      async () => {
        confirm.disabled = true;
        try {
          const res = await vd.confirmOrder(target, fields, preview, transcriptId);
          message('success', res);
          show('editor');
          if (transcriptId) {
            await vd.markOrderSent(transcriptId, target, res);
            transcriptId = null;
          }
          await renderOrdersList();
        } catch (e) {
          message('error', errorMessage(e));
        } finally {
          confirm.disabled = false;
        }
      },
      'primary',
    );
    actions.append(confirm);
  } else if (preview.type === 'csv') {
    body.append(el('h3', 'CSV-Inhalt'), el('pre', preview.data, 'preview-pre'));
    const save = button(
      'CSV-Datei speichern',
      async () => {
        try {
          if (await vd.saveCsv(preview.data)) {
            await markLocalSent('csv', 'CSV gespeichert');
            message('success', 'CSV-Datei gespeichert');
          }
        } catch (e) {
          message('error', errorMessage(e));
        }
      },
      'primary',
    );
    const copy = button('In die Zwischenablage', async () => {
      await vd.copyText(preview.data);
      await markLocalSent('csv', 'CSV kopiert');
      message('success', 'CSV in die Zwischenablage kopiert');
    });
    actions.append(save, copy);
  } else if (preview.type === 'email') {
    body.append(el('h3', 'E-Mail-Text'), el('pre', preview.data, 'preview-pre'));
    const openMail = button(
      'Im E-Mail-Programm öffnen',
      async () => {
        const subject = `Bestellung: ${fields.productName || fields.customerName || 'Neu'}`;
        const mailto = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(preview.data)}`;
        await vd.openExternal(mailto);
        await markLocalSent('email', 'E-Mail-Entwurf geöffnet');
        message('success', 'E-Mail-Entwurf im Mail-Programm geöffnet');
      },
      'primary',
    );
    setButtonContent(openMail, 'mail', 'Im E-Mail-Programm öffnen');

    const copy = button('Text kopieren', async () => {
      await vd.copyText(preview.data);
      await markLocalSent('email', 'E-Mail-Text kopiert');
      message('success', 'E-Mail-Text kopiert');
    });
    actions.append(openMail, copy);
  } else if (preview.type === 'google_sheets') {
    body.append(el('h3', 'Tabellenzeile (Tab-getrennt)'), el('pre', preview.data, 'preview-pre'));
    const push = button(
      'In Google Sheets eintragen',
      async () => {
        push.disabled = true;
        try {
          const res = await vd.pushOrderToSheets(fields, transcriptId);
          message('success', res);
          show('editor');
          if (transcriptId) {
            await vd.markOrderSent(transcriptId, target, res);
            transcriptId = null;
          }
          await renderOrdersList();
        } catch (e) {
          message('error', errorMessage(e));
        } finally {
          push.disabled = false;
        }
      },
      'primary',
    );
    const copy = button('Zeile kopieren', async () => {
      await vd.copyText(preview.data);
      await markLocalSent('google_sheets', 'Tabellenzeile kopiert');
      message('success', 'Tabellenzeile in die Zwischenablage kopiert');
    });
    actions.append(push, copy);
    if (preview.sheetUrl) {
      actions.append(button('Tabelle öffnen', () => void vd.openExternal(preview.sheetUrl!)));
    }
  } else {
    // ShopPreview
    const shopPreview = preview as ShopPreview;
    const c = shopPreview.customer;
    const custBadge = c.isNew ? el('span', 'Neu', 'badge') : null;
    const custInfo = [c.name, c.email, c.street, `${c.zip} ${c.city}`].filter(Boolean).join(', ');
    const custDiv = el('div');
    custDiv.append(el('strong', 'Kunde & Anschrift: '), custInfo);
    if (custBadge) custDiv.append(' ', custBadge);

    body.append(el('h3', 'Kunde & Anschrift'), custDiv);

    if (shopPreview.delivery.differs) {
      const d = shopPreview.delivery;
      const delInfo = [d.name, d.street, `${d.zip} ${d.city}`].filter(Boolean).join(', ');
      body.append(el('h3', 'Lieferanschrift'), el('p', delInfo));
    }

    const p = shopPreview.product;
    const prodDiv = el('div');
    prodDiv.append(el('strong', `${p.quantity} × `), p.name, ` (${p.number})`);
    if (p.found) prodDiv.append(' ', el('span', 'Gefunden', 'badge sent'));
    else prodDiv.append(' ', el('span', 'Nicht gefunden', 'badge danger'));
    body.append(el('h3', 'Produkt'), prodDiv);

    if (p.priceGross !== undefined) {
      body.append(
        el(
          'p',
          `Einzelpreis: ${formatEuro(p.priceGross)} · Gesamt: ${formatEuro(p.priceGross * Math.max(1, p.quantity || 1))}`,
          'mono-meta',
        ),
      );
    }
    if (!p.found) {
      body.append(
        el(
          'p',
          'Artikel wurde im Shop nicht gefunden – bitte Artikelnummer oder Bezeichnung prüfen.',
          'muted',
        ),
      );
    }
    if (target === 'tiktok_shop') {
      body.append(
        el(
          'p',
          'Hinweis: Die TikTok Shop Open API unterstützt Katalog-Sync und Produktsuche, erlaubt aber kein manuelles Anlegen von Bestellungen per API. Bitte für den Export CSV, Google Sheets oder E-Mail wählen.',
          'muted',
        ),
      );
    }

    const send = button(
      `An ${TARGET_LABELS[target]} senden`,
      async () => {
        send.disabled = true;
        try {
          const res = await vd.confirmOrder(target, fields, preview, transcriptId);
          message('success', res);
          show('editor');
          if (transcriptId) {
            await vd.markOrderSent(transcriptId, target, res);
            transcriptId = null;
          }
          await renderOrdersList();
        } catch (e) {
          message('error', errorMessage(e));
        } finally {
          send.disabled = false;
        }
      },
      'primary',
    );
    send.disabled = !p.found || target === 'tiktok_shop';
    actions.append(send);
  }

  actions.append(button('Zurück', () => show('editor')));
  show('preview');
}

async function processFields(): Promise<void> {
  const fields = getFields();
  if (transcriptId) await vd.updateOrderFields(transcriptId, fields).catch(() => {});
  message('info', 'Erstelle Vorschau…');
  try {
    const preview = await vd.previewOrder(target, fields);
    clearMessage();
    renderPreview(fields, preview);
  } catch (e) {
    message('error', `Vorschau fehlgeschlagen:\n${errorMessage(e)}`);
  }
}

export async function renderOrdersList(): Promise<void> {
  const items = await vd.listOrders();
  const list = $('orders-list');
  $('orders-delete-all').classList.toggle('hidden', items.length === 0);
  $('orders-export-csv').classList.toggle('hidden', items.length === 0);
  if (items.length === 0) {
    list.replaceChildren(el('p', 'Noch keine Transkripte', 'muted'));
    return;
  }
  list.replaceChildren(
    ...items.map((t) => {
      const card = el('div', undefined, 'card');
      const head = el('div', undefined, 'card-head');
      const sentLabel = t.sentTarget ? TARGET_LABELS[t.sentTarget] : undefined;
      head.append(
        el('div', t.fields.customerName || 'Unbekannter Kunde', 'title'),
        el(
          'span',
          t.status === 'sent' ? (sentLabel ? `Gesendet · ${sentLabel}` : 'Gesendet') : 'Entwurf',
          t.status === 'sent' ? 'badge sent' : 'badge',
        ),
      );
      const product = [t.fields.quantity > 1 ? `${t.fields.quantity} ×` : '', t.fields.productName]
        .filter(Boolean)
        .join(' ');
      card.append(
        head,
        el('div', product || '–'),
        el('div', new Date(t.createdAt).toLocaleString('de-DE'), 'muted'),
        el('div', t.transcriptText.slice(0, 160), 'preview'),
      );
      const del = button(
        'Löschen',
        async () => {
          if (!window.confirm('Dieses Transkript endgültig löschen?')) return;
          await vd.deleteOrder(t.id);
          if (transcriptId === t.id) transcriptId = null;
          await renderOrdersList();
        },
        'link-btn danger',
      );
      del.addEventListener('click', (e) => e.stopPropagation());
      card.append(del);
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.addEventListener('click', () => openOrder(t));
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openOrder(t);
        }
      });
      return card;
    }),
  );
}

export function initOrders(showView: (view: View) => void): void {
  navigate = showView;
  renderTargets();
  setButtonContent($<HTMLButtonElement>('memo-toggle'), 'mic', 'Diktat starten');
  setButtonContent($<HTMLButtonElement>('order-scan'), 'scan', 'E-Mail scannen');
  setButtonContent($<HTMLButtonElement>('order-paste'), 'file-input', 'Text einfügen');
  setButtonContent($<HTMLButtonElement>('orders-export-csv'), 'download', 'CSV exportieren');

  $('orders-export-csv').addEventListener('click', async () => {
    try {
      const items = await vd.listOrders();
      if (!items.length) return;
      const name = `voicedata_transkripte_${new Date().toISOString().slice(0, 10)}.csv`;
      if (await vd.saveTextFile(name, buildOrdersListCsv(items))) {
        showBanner('Transkripte als CSV exportiert', 'success');
      }
    } catch (e) {
      showBanner(errorMessage(e), 'error');
    }
  });

  $('order-scan').addEventListener('click', async () => {
    const text = await scanDialog();
    if (text !== null) await importOrders([text]);
  });
  $('order-paste').addEventListener('click', async () => {
    const text = await textDialog('Text einfügen', 'Bestelldaten auslesen');
    if (text !== null) await importOrders([text]);
  });
  void enableImportDrop($('view-order'), (imports) => void importOrders(imports.map((imp) => imp.text)));

  $('memo-toggle').addEventListener('click', () => void toggleMemo());
  $('order-preview-btn').addEventListener('click', () => void processFields());
  $('order-close').addEventListener('click', () => {
    show('none');
    clearMessage();
  });
  for (const k of ['productName', 'productNumber'] as const) {
    input(k).addEventListener('input', () => void suggest(input(k).value));
  }
  $('product-search-open').addEventListener('click', () => {
    $('product-search').classList.toggle('hidden');
    $<HTMLInputElement>('product-search-query').value =
      input('productName').value || input('productNumber').value;
    void runProductSearch();
  });
  $('product-search-query').addEventListener('input', () => void runProductSearch());
  $('orders-delete-all').addEventListener('click', async () => {
    if (!window.confirm('Wirklich alle Transkripte löschen?')) return;
    await vd.deleteAllOrders();
    transcriptId = null;
    await renderOrdersList();
  });
}
