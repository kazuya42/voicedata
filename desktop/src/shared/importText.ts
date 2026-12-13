// Text aus Scans und E-Mails für Bestellung, Notizen und Aufgaben aufbereiten.
import type { Email } from 'postal-mime';

// Ergebnis eines Imports; title z. B. der E-Mail-Betreff (für Notiz-Titel).
export type ImportedText = { text: string; title?: string };

const norm = (line: string) => line.trim().replace(/\s+/g, ' ');

// Mehrere Scan-Ausschnitte (je Zeilen von oben nach unten) zu einem Text zusammenfügen.
// Wurde beim Weiterscrollen überlappend aufgenommen, kommen dieselben Zeilen am Ende eines
// Ausschnitts und am Anfang des nächsten vor – sie werden nur einmal übernommen. Bis zu zwei
// angeschnittene (falsch erkannte) Zeilen am Bildrand werden dabei übersprungen.
export function joinScanParts(parts: string[][]): string {
  const out: string[] = [];
  for (const raw of parts) {
    const lines = raw.map(norm).filter(Boolean);
    let best = { k: 0, skipNext: 0, dropOut: 0 };
    for (let skipNext = 0; skipNext <= 2; skipNext++) {
      for (let dropOut = 0; dropOut <= 2; dropOut++) {
        const end = out.length - dropOut;
        for (let k = Math.min(end, lines.length - skipNext); k > best.k; k--) {
          const tail = out.slice(end - k, end);
          const head = lines.slice(skipNext, skipNext + k);
          // Eine einzelne kurze Zeile („Danke,“) reicht nicht als Beleg für eine Überlappung.
          if (k === 1 && head[0].length < 12) continue;
          if (tail.every((line, i) => line === head[i])) {
            best = { k, skipNext, dropOut };
            break;
          }
        }
      }
    }
    if (best.k) {
      out.splice(out.length - best.dropOut, best.dropOut);
      out.push(...lines.slice(best.skipNext + best.k));
    } else {
      out.push(...lines);
    }
  }
  return out.join('\n');
}

const ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  auml: 'ä',
  ouml: 'ö',
  uuml: 'ü',
  Auml: 'Ä',
  Ouml: 'Ö',
  Uuml: 'Ü',
  szlig: 'ß',
  euro: '€',
};

// Reine HTML-Mails: Tags entfernen, Block-Elemente als Zeilenumbruch, gängige Entities auflösen.
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (match, name: string) => ENTITIES[name] ?? match)
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Geparste .eml-Datei → Kopfzeilen (Absender = Kunden-E-Mail für die Bestellung) + Text.
export function emailToText(email: Email): ImportedText {
  const box = email.from && (email.from.group ? email.from.group[0] : email.from);
  const from = box ? (box.name ? `${box.name} <${box.address}>` : box.address) : '';
  const date = email.date ? new Date(email.date) : null;
  const header = [
    email.subject && `Betreff: ${email.subject}`,
    from && `Von: ${from}`,
    date && !Number.isNaN(date.getTime()) && `Datum: ${date.toLocaleString('de-DE')}`,
  ].filter(Boolean);
  const body = (email.text?.trim() || htmlToText(email.html ?? '')).replace(/\r\n/g, '\n');
  return {
    text: [...header, '', body].join('\n').trim(),
    ...(email.subject && { title: email.subject }),
  };
}

// Erzeugt ohne KI direkt eine Aufgabe aus einer gezogenen E-Mail oder einem Text:
// Betreff (bzw. erste Zeile) als Titel, vollständiger Text als aufklappbare Details.
export function directTaskFromImport(imp: ImportedText): { title: string; details?: string } {
  const full = imp.text.trim();
  const subject =
    imp.title?.trim() || full.match(/^Betreff:\s*(.+)$/im)?.[1]?.trim() || '';
  if (subject) {
    const title = subject.length > 140 ? `${subject.slice(0, 139).trimEnd()}…` : subject;
    return { title, ...(full && full !== title ? { details: full } : {}) };
  }
  const first =
    (full
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) ?? '')
      .replace(/^[-*•\d+.)]+\s*/, '')
      .trim() || full;
  const title = first.length > 140 ? `${first.slice(0, 139).trimEnd()}…` : first;
  return { title, ...(full && full !== title ? { details: full } : {}) };
}

// Erkennt E-Mails anhand typischer RFC-822-Kopfzeilen, auch ohne .eml-Endung oder MIME-Typ.
export function looksLikeRfc822(bytes: Uint8Array): boolean {
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 1024));
  const matches = head.match(
    /^(From|Received|MIME-Version|Subject|Date|Content-Type|Return-Path|Message-ID):\s/gim,
  );
  return (matches?.length ?? 0) >= 2;
}
