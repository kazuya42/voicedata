// E-Mail scannen: Bildschirmbereich aufziehen (macOS-Bereichsauswahl) und Text mit Apple Vision
// erkennen (vd-ocr, scripts/ocr.swift). Die fertige App bringt vd-ocr mit (Resources/vd-ocr);
// im Entwicklungsmodus liegt es unter vendor/ (npm run ocr).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import type { BrowserWindow } from 'electron';
import { app, nativeImage, systemPreferences } from 'electron';
import type { ScanPart } from '../shared/types';

function screenAccessError(): string {
  const target = app.isPackaged
    ? '„VoiceData Desktop“'
    : '„Electron“ (bzw. dem startenden Editor/Terminal im Entwicklungsmodus)';
  return `Keine Berechtigung für Bildschirmaufnahme – bitte in Systemeinstellungen › Datenschutz & Sicherheit › Bildschirm- & Systemaudioaufnahme ${target} erlauben (ggf. App danach kurz neu starten).`;
}

const run = promisify(execFile);

const tmpFile = (ext: string) =>
  path.join(os.tmpdir(), `vd-scan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`);

async function recognize(file: string): Promise<string[]> {
  const cli = [
    path.join(process.resourcesPath ?? '', 'vd-ocr'),
    path.join(app.getAppPath(), 'vendor', 'vd-ocr'),
  ].find((p) => fs.existsSync(p));
  if (!cli) throw new Error('Texterkennung (vd-ocr) fehlt – bitte "npm run ocr" ausführen');
  const { stdout } = await run(cli, [file], { timeout: 60_000 });
  return stdout.split('\n').filter((line) => line.trim());
}

// Bild (Drag & Drop) → erkannte Zeilen.
export async function ocrImage(bytes: Uint8Array, ext: string): Promise<string[]> {
  const file = tmpFile(ext.replace(/[^a-z0-9]/gi, '') || 'png');
  fs.writeFileSync(file, bytes);
  try {
    return await recognize(file);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

// Fenster ausblenden, Bereich aufziehen lassen (Esc = abbrechen → null), Text erkennen.
export async function captureRegion(
  win: BrowserWindow | null,
  show: () => void,
): Promise<ScanPart | null> {
  const file = tmpFile('png');
  const wasVisible = win?.isVisible() ?? false;
  if (wasVisible) {
    win?.hide();
    await sleep(250); // Ausblend-Animation abwarten
  }
  try {
    // -i: Bereich bzw. mit Leertaste Fenster wählen, -x: ohne Ton, -o: ohne Fensterschatten.
    await run('/usr/sbin/screencapture', ['-i', '-x', '-o', file]);
  } finally {
    if (wasVisible) show();
  }
  if (!fs.existsSync(file)) return null;
  try {
    const lines = await recognize(file);
    if (!lines.length && systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
      throw new Error(screenAccessError());
    }
    const thumb = nativeImage.createFromPath(file).resize({ width: 320 }).toDataURL();
    return { thumb, lines };
  } finally {
    fs.rmSync(file, { force: true });
  }
}
