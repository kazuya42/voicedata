import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { promisify } from 'node:util';
import type { BrowserWindow } from 'electron';
import { app } from 'electron';
import type { NativeDropFile } from '../shared/types';
import { IPC } from '../shared/types';

type NativeAddon = {
  install(
    handle: Buffer,
    cb: (ev: {
      type: 'dragstate' | 'drop';
      active?: boolean;
      dir?: string;
      files?: string[];
      fromOutlook?: boolean;
      html?: string;
      text?: string;
      error?: string;
    }) => void,
  ): void;
};

const execFileAsync = promisify(execFile);

const OUTLOOK_APPLESCRIPT = `
on run argv
  set outDir to item 1 of argv
  tell application "Microsoft Outlook"
    set theSel to selection
    if theSel is missing value or theSel is {} then
      try
        set theSel to selected objects
      end try
    end if
    
    set idx to 1
    repeat with m in theSel
      try
        set mClass to (class of m) as string
        if mClass contains "message" then
          set emlPath to outDir & "/outlook-" & idx & ".eml"
          try
            save m in POSIX file emlPath
            set idx to idx + 1
          on error
            try
              set rawSrc to source of m
              set theFile to open for access POSIX file emlPath with write permission
              set eof theFile to 0
              write rawSrc to theFile as «class utf8»
              close access theFile
              set idx to idx + 1
            on error
              set subj to subject of m
              set snd to sender of m
              set sndName to name of snd
              set sndAddr to address of snd
              set msgBody to plain text content of m
              if msgBody is missing value then
                set msgBody to content of m
              end if
              set rawSrc to "Subject: " & subj & return & "From: " & sndName & " <" & sndAddr & ">" & return & return & msgBody
              set theFile to open for access POSIX file emlPath with write permission
              set eof theFile to 0
              write rawSrc to theFile as «class utf8»
              close access theFile
              set idx to idx + 1
            end try
          end try
        end if
      end try
    end repeat
  end tell
end run
`;

async function readOutlookSelection(): Promise<NativeDropFile[]> {
  const tmpDir = fs.mkdtempSync(path.join(app.getPath('temp'), 'vd-outlook-'));
  try {
    await execFileAsync('/usr/bin/osascript', ['-e', OUTLOOK_APPLESCRIPT, tmpDir], {
      timeout: 6000,
      maxBuffer: 25 * 1024 * 1024,
    });
    if (!fs.existsSync(tmpDir)) return [];
    const entries = fs.readdirSync(tmpDir);
    const files: NativeDropFile[] = [];
    for (const entry of entries) {
      const fullPath = path.join(tmpDir, entry);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isFile()) {
          const bytes = fs.readFileSync(fullPath);
          files.push({ name: entry, bytes: new Uint8Array(bytes) });
        }
      } catch {
        // ignore individual file read errors
      }
    }
    return files;
  } catch (err) {
    console.error('Failed to read Outlook selection via AppleScript:', err);
    return [];
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
}

export function attachFilePromiseSupport(
  win: BrowserWindow,
  send: (channel: string, payload: unknown) => void,
): void {
  if (process.platform !== 'darwin') return;

  const require = createRequire(__filename);
  const addonPaths = [
    path.join(process.resourcesPath ?? '', 'vd-file-promise.node'),
    path.join(app.getAppPath(), 'vendor', 'vd-file-promise.node'),
  ];

  let addon: NativeAddon | null = null;
  for (const p of addonPaths) {
    try {
      if (fs.existsSync(p)) {
        addon = require(p) as NativeAddon;
        break;
      }
    } catch (e) {
      console.warn(`Failed to load native addon from ${p}:`, e);
    }
  }

  if (!addon) {
    console.warn('vd-file-promise.node native addon not found; native drag-and-drop file promises disabled.');
    return;
  }

  const setupHook = () => {
    try {
      if (win.isDestroyed()) return;
      const handle = win.getNativeWindowHandle();
      addon?.install(handle, async (ev) => {
        if (ev.type === 'dragstate') {
          send(IPC.nativeDragState, { active: Boolean(ev.active) });
        } else if (ev.type === 'drop') {
          if (!win.isDestroyed()) {
            win.focus();
          }

          const files: NativeDropFile[] = [];
          const rawFiles = ev.files ?? [];
          try {
            for (const filePath of rawFiles) {
              try {
                if (fs.existsSync(filePath)) {
                  const stat = fs.statSync(filePath);
                  if (stat.isFile()) {
                    const bytes = fs.readFileSync(filePath);
                    files.push({
                      name: path.basename(filePath),
                      bytes: new Uint8Array(bytes),
                    });
                  }
                }
              } catch (e) {
                console.error(`Failed to read dropped file ${filePath}:`, e);
              }
            }

            if (files.length === 0 && ev.fromOutlook) {
              const outlookFiles = await readOutlookSelection();
              files.push(...outlookFiles);
            }

            send(IPC.nativeDrop, {
              files,
              html: ev.html || undefined,
              text: ev.text || undefined,
              error: ev.error || undefined,
            });
          } finally {
            if (ev.dir) {
              try {
                fs.rmSync(ev.dir, { recursive: true, force: true });
              } catch (e) {
                console.error(`Failed to clean up drop dir ${ev.dir}:`, e);
              }
            }
          }
        }
      });
    } catch (e) {
      console.error('Failed to attach native file promise support to window handle:', e);
    }
  };

  setupHook();
  win.webContents.on('did-finish-load', () => {
    setupHook();
  });
}
