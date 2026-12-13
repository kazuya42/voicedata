// Einstellungen: KI-Anbieter (OpenAI/OpenRouter/Ollama) und Zugangsdaten aller Integrationen
// der Mobil-App (Shopware, Shopify, TikTok Shop, HubSpot, Google Sheets) inkl. Tests und Artikel-Sync.
import { icon } from './icons';
import { DEFAULT_LLM_MODEL, DEFAULT_OLLAMA_URL } from '../../../src/lib/llm';
import type { LlmProvider } from '../../../src/lib/llm';
import type { CatalogShop } from '../../../src/lib/types';
import type { Creds, DesktopCredKey, IntegrationTest, Settings } from '../shared/types';
import { $, button, el, errorMessage, showBanner, vd } from './dom';

type FieldDef = {
  key: DesktopCredKey;
  label: string;
  placeholder: string;
  secret?: boolean;
  multiline?: boolean;
};

type SectionDef = {
  title: string;
  fields: FieldDef[];
  test?: { kind: IntegrationTest; ok: string };
  sync?: CatalogShop;
  shopwareIds?: boolean;
};

const SECTIONS: SectionDef[] = [
  {
    title: 'Shopware',
    fields: [
      { key: 'shopwareUrl', label: 'Shop-URL', placeholder: 'https://mein-shop.de' },
      { key: 'shopwareClientId', label: 'Client-ID (Integration)', placeholder: 'SWIA…' },
      { key: 'shopwareClientSecret', label: 'Client-Secret', placeholder: '•••', secret: true },
      {
        key: 'shopwareIds',
        label: 'Instanz-IDs (JSON, optional – leer = Standard-Testshop)',
        placeholder: '{ … }',
        multiline: true,
      },
      {
        key: 'shopwareBasicUser',
        label: 'HTTP-Basic-Auth Benutzer (optional)',
        placeholder: 'benutzername',
      },
      {
        key: 'shopwareBasicPass',
        label: 'HTTP-Basic-Auth Passwort (optional)',
        placeholder: 'passwort',
        secret: true,
      },
    ],
    test: { kind: 'shopware', ok: 'Shopware-Anmeldung funktioniert' },
    sync: 'shopware',
    shopwareIds: true,
  },
  {
    title: 'Shopify',
    fields: [
      { key: 'shopifyDomain', label: 'Shop-Domain', placeholder: 'mein-shop.myshopify.com' },
      {
        key: 'shopifyToken',
        label: 'Admin-API-Token (Custom App)',
        placeholder: 'shpat_…',
        secret: true,
      },
    ],
    test: { kind: 'shopify', ok: 'Shopify-Verbindung funktioniert' },
    sync: 'shopify',
  },
  {
    title: 'TikTok Shop',
    fields: [
      { key: 'tiktokAppKey', label: 'App Key', placeholder: '7xyz…' },
      { key: 'tiktokAppSecret', label: 'App Secret', placeholder: '•••', secret: true },
      {
        key: 'tiktokAccessToken',
        label: 'Access Token (aus Seller Center)',
        placeholder: 'ROW_…',
        secret: true,
      },
      { key: 'tiktokShopCipher', label: 'Shop Cipher', placeholder: 'ROW_…' },
    ],
    test: { kind: 'tiktok_shop', ok: 'TikTok Shop Verbindung funktioniert' },
    sync: 'tiktok_shop',
  },
  {
    title: 'HubSpot',
    fields: [
      { key: 'hubspotToken', label: 'Private-App-Token', placeholder: 'pat-…', secret: true },
    ],
    test: { kind: 'hubspot', ok: 'HubSpot-Verbindung funktioniert' },
  },
  {
    title: 'Google Sheets',
    fields: [
      {
        key: 'googleScriptUrl',
        label: 'Apps Script URL (für direkten Push)',
        placeholder: 'https://script.google.com/macros/s/…/exec',
      },
      {
        key: 'googleSheetId',
        label: 'Sheet-ID (optional, für „Sheet öffnen“)',
        placeholder: '1a2b3c4d…',
      },
    ],
  },
];

const inputs = new Map<DesktopCredKey, HTMLInputElement | HTMLTextAreaElement>();
const syncCounts = new Map<CatalogShop, number>();
const metaUpdaters = new Map<string, () => void>();

// Zugangsdaten erst speichern, dann mit den gespeicherten Werten arbeiten (wie in der Mobil-App).
async function withSavedCreds(btn: HTMLButtonElement, fn: () => Promise<void>): Promise<void> {
  btn.disabled = true;
  try {
    await vd.saveCreds(collectCreds());
    await fn();
  } catch (e) {
    showBanner(errorMessage(e));
  } finally {
    btn.disabled = false;
  }
}

function updateSectionMeta(title: string, metaEl: HTMLElement, syncShop?: CatalogShop): void {
  const sectionDef = SECTIONS.find((s) => s.title === title);
  if (!sectionDef) return;
  const hasValue = sectionDef.fields.some((f) => {
    const inputNode = inputs.get(f.key);
    return inputNode && inputNode.value.trim().length > 0;
  });
  const count = syncShop ? (syncCounts.get(syncShop) ?? 0) : 0;
  let text = hasValue ? 'Konfiguriert' : 'Nicht verbunden';
  if (syncShop && count > 0) {
    text += ` · ${count} Artikel`;
  }
  metaEl.textContent = text;
}

async function refreshSyncCounts(): Promise<void> {
  const counts = await vd.catalogCounts();
  for (const [shop, count] of Object.entries(counts)) {
    syncCounts.set(shop as CatalogShop, count);
  }
  for (const updater of metaUpdaters.values()) updater();
}

export function initCredsForm(): void {
  inputs.set('openaiKey', $<HTMLInputElement>('cred-openaiKey'));
  inputs.set('openrouterKey', $<HTMLInputElement>('cred-openrouterKey'));

  const root = $('cred-sections');
  for (const section of SECTIONS) {
    const details = el('details', undefined, 'integration-card');

    const summary = el('summary', undefined, 'integration-head');
    const titleSpan = el('span', section.title, 'integration-title');
    const rightSpan = el('span', undefined, 'integration-head-right');
    const metaSpan = el('span', 'Nicht verbunden', 'integration-meta');
    const chevronSvg = icon('chevron-down');
    chevronSvg.classList.add('chevron');
    rightSpan.append(metaSpan, chevronSvg);
    summary.append(titleSpan, rightSpan);

    const body = el('div', undefined, 'integration-body');

    const updateMeta = () => updateSectionMeta(section.title, metaSpan, section.sync);
    metaUpdaters.set(section.title, updateMeta);

    for (const f of section.fields) {
      const label = el('label', f.label, 'field');
      const input = f.multiline ? el('textarea') : el('input');
      if (input instanceof HTMLInputElement) input.type = f.secret ? 'password' : 'text';
      input.placeholder = f.placeholder;
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.addEventListener('input', updateMeta);
      label.append(input);
      body.append(label);
      inputs.set(f.key, input);
    }
    const actions = el('div', undefined, 'actions');
    if (section.test) {
      const { kind, ok } = section.test;
      const b = button('Verbindung testen', () =>
        withSavedCreds(b, async () => {
          await vd.testIntegration(kind);
          showBanner(ok, 'success');
        }),
      );
      actions.append(b);
    }
    if (section.sync) {
      const shop = section.sync;
      const b = button('Artikel sync', () =>
        withSavedCreds(b, async () => {
          b.textContent = 'Synchronisiere…';
          try {
            const n = await vd.syncCatalog(shop);
            showBanner(`${n} Artikel lokal gespeichert`, 'success');
          } finally {
            b.textContent = 'Artikel sync';
            await refreshSyncCounts();
          }
        }),
      );
      actions.append(b);
    }
    if (section.shopwareIds) {
      const b = button('IDs sync', () =>
        withSavedCreds(b, async () => {
          const json = await vd.syncShopwareIds();
          const field = inputs.get('shopwareIds');
          if (field) field.value = json;
          updateMeta();
          showBanner('Instanz-IDs wurden automatisch aus dem Shop gelesen und gespeichert', 'success');
        }),
      );
      actions.append(b);
    }
    if (actions.childElementCount) body.append(actions);
    details.append(summary, body);
    root.append(details);
  }

  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="engine"]')) {
    r.addEventListener('change', () => renderAiFields());
  }

  // Modellnamen sind anbieterspezifisch → beim Wechsel leeren (dann gilt der Standard).
  $('ai-provider').addEventListener('change', () => {
    $<HTMLInputElement>('ai-model').value = '';
    renderAiFields();
  });
  $('ollama-load-models').addEventListener('click', () => void loadOllamaModels(true));
  $('ai-test').addEventListener('click', async () => {
    const btn = $<HTMLButtonElement>('ai-test');
    btn.disabled = true;
    btn.textContent = 'Teste…';
    try {
      // Erst speichern, damit der Test genau die Auswahl im Formular prüft.
      await vd.saveSettings(collectAiSettings());
      await vd.saveCreds(collectCreds());
      await vd.testIntegration('ai');
      showBanner('KI-Verbindung funktioniert', 'success');
    } catch (e) {
      showBanner(errorMessage(e), 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Verbindung testen';
    }
  });
}

function renderAiFields(): void {
  const provider = $<HTMLSelectElement>('ai-provider').value as LlmProvider;
  const engineOpenAi =
    document.querySelector<HTMLInputElement>('input[name="engine"]:checked')?.value === 'openai';
  $('openai-key-field').classList.toggle('hidden', provider !== 'openai' && !engineOpenAi);
  $('openrouter-key-field').classList.toggle('hidden', provider !== 'openrouter');
  $('ollama-url-field').classList.toggle('hidden', provider !== 'ollama');
  $('ollama-load-models').classList.toggle('hidden', provider !== 'ollama');
  $('ai-model-hint').textContent =
    provider === 'ollama'
      ? '(installiertes Modell wählen)'
      : `(leer = ${DEFAULT_LLM_MODEL[provider]})`;
  const options = $('ai-model-options');
  if (provider === 'openrouter') {
    options.replaceChildren(
      ...[
        'openai/gpt-4o-mini',
        'anthropic/claude-haiku-4.5',
        'anthropic/claude-sonnet-4.5',
        'google/gemini-2.5-flash',
      ].map((m) => Object.assign(el('option'), { value: m })),
    );
  } else if (provider === 'openai') {
    options.replaceChildren(Object.assign(el('option'), { value: 'gpt-4o-mini' }));
  } else {
    void loadOllamaModels(false);
  }
}

async function loadOllamaModels(announce: boolean): Promise<void> {
  try {
    const models = await vd.listOllamaModels($<HTMLInputElement>('ollama-url').value.trim());
    $('ai-model-options').replaceChildren(
      ...models.map((m) => Object.assign(el('option'), { value: m })),
    );
    if (announce) {
      showBanner(
        models.length
          ? `${models.length} Ollama-Modelle gefunden – im Feld „Modell“ auswählen`
          : 'Ollama läuft, aber es ist kein Modell installiert (z. B. „ollama pull qwen3:8b“)',
        models.length ? 'info' : 'error',
      );
    }
  } catch (e) {
    if (announce) showBanner(errorMessage(e), 'error');
  }
}

export async function loadCredsForm(settings: Settings): Promise<void> {
  const creds = await vd.getCreds();
  for (const [key, input] of inputs) input.value = creds[key];
  $<HTMLSelectElement>('ai-provider').value = settings.aiProvider;
  $<HTMLInputElement>('ai-model').value = settings.aiModel;
  $<HTMLInputElement>('ollama-url').value = settings.ollamaUrl || DEFAULT_OLLAMA_URL;
  renderAiFields();
  await refreshSyncCounts();
}

export function collectCreds(): Partial<Creds> {
  const patch: Partial<Creds> = {};
  for (const [key, input] of inputs) patch[key] = input.value;
  return patch;
}

export function collectAiSettings(): Pick<Settings, 'aiProvider' | 'aiModel' | 'ollamaUrl'> {
  return {
    aiProvider: $<HTMLSelectElement>('ai-provider').value as LlmProvider,
    aiModel: $<HTMLInputElement>('ai-model').value.trim(),
    ollamaUrl: $<HTMLInputElement>('ollama-url').value.trim() || DEFAULT_OLLAMA_URL,
  };
}
