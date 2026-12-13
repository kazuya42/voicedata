// Kleine DOM-Helfer, die alle Renderer-Module teilen.
import type { VdApi } from '../shared/types';
import { icon } from './icons';

declare global {
  interface Window {
    vd: VdApi;
  }
}

export const vd = window.vd;

export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Element #${id} fehlt`);
  return node as T;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function button(label: string, onClick: () => void, className?: string): HTMLButtonElement {
  const b = el('button', label, className);
  b.addEventListener('click', onClick);
  return b;
}

// Electron verpackt Fehler aus ipcMain.handle als „Error invoking remote method …: Error: <msg>“.
export function errorMessage(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    '',
  );
}

export type BannerKind = 'info' | 'success' | 'error' | 'progress';
export type BannerAction = { label: string; onClick: () => void };

export type SetupTarget = 'whisper' | 'ollama' | 'ai';

let setupHandler: ((target: SetupTarget) => void) | null = null;
export function setBannerSetupHandler(fn: (target: SetupTarget) => void): void {
  setupHandler = fn;
}

let bannerTimer: number | undefined;
export function showBanner(
  message: string,
  kind: BannerKind = 'error',
  action?: BannerAction,
): void {
  const banner = $('banner');
  if (!action) {
    if (/Bildschirm-?\s*&\s*Systemaudioaufnahme|Bildschirmaufnahme/i.test(message)) {
      action = {
        label: 'Systemeinstellungen öffnen',
        onClick: () => void vd.openPrivacySettings('screen'),
      };
    } else if (/Mikrofon.*(nicht verfügbar|verweigert|Systemeinstellungen)/i.test(message)) {
      action = {
        label: 'Systemeinstellungen öffnen',
        onClick: () => void vd.openPrivacySettings('microphone'),
      };
    } else if (/Kalender-?Zugriff|Datenschutz.*Kalender/i.test(message)) {
      action = {
        label: 'Systemeinstellungen öffnen',
        onClick: () => void vd.openPrivacySettings('calendar'),
      };
    } else if (setupHandler && /Whisper-Modell .* nicht heruntergeladen/i.test(message)) {
      const go = setupHandler;
      action = {
        label: 'Modell jetzt laden',
        onClick: () => go('whisper'),
      };
    } else if (
      setupHandler &&
      /Ollama.*(nicht erreichbar|kein Modell)|ECONNREFUSED.*11434|fetch failed/i.test(message)
    ) {
      const go = setupHandler;
      action = {
        label: 'Ollama einrichten',
        onClick: () => go('ollama'),
      };
    } else if (
      setupHandler &&
      /(OpenAI|OpenRouter|API)-?Key fehlt|Kein KI-Key/i.test(message)
    ) {
      const go = setupHandler;
      action = {
        label: 'KI einrichten',
        onClick: () => go('ai'),
      };
    }
  }
  const parts: Node[] = [el('span', message, 'banner-text')];
  if (action) {
    const btn = el('button', undefined, 'banner-action');
    btn.type = 'button';
    btn.append(document.createTextNode(action.label), icon('arrow-up-right'));
    btn.addEventListener('click', action.onClick);
    parts.push(btn);
  }
  banner.replaceChildren(...parts);
  banner.className = `banner ${kind === 'progress' ? 'info' : kind}`;
  clearTimeout(bannerTimer);
  if (kind !== 'progress') {
    const ms = action ? 20_000 : kind === 'error' ? 12_000 : 6_000;
    bannerTimer = window.setTimeout(() => banner.classList.add('hidden'), ms);
  }
}

export function hideBanner(): void {
  clearTimeout(bannerTimer);
  $('banner').classList.add('hidden');
}

export type View = 'live' | 'meetings' | 'tasks' | 'notes' | 'order' | 'orders' | 'settings';
export const VIEWS: View[] = ['live', 'meetings', 'tasks', 'notes', 'order', 'orders', 'settings'];
