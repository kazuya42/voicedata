import PostalMime from 'postal-mime';
import { describe, expect, test } from 'vitest';
import { emailToText, htmlToText, joinScanParts } from '../src/shared/importText';

describe('joinScanParts', () => {
  test('overlapping lines between scrolled screenshots appear only once', () => {
    const a = ['Hallo Herr Müller,', 'bitte liefern Sie 12 Stück', 'Schraube M8x40 (Art. 4711)'];
    const b = ['bitte liefern Sie 12 Stück', 'Schraube M8x40 (Art. 4711)', 'an Müller Bau GmbH'];
    expect(joinScanParts([a, b])).toBe(
      'Hallo Herr Müller,\nbitte liefern Sie 12 Stück\nSchraube M8x40 (Art. 4711)\nan Müller Bau GmbH',
    );
  });

  test('half-cut lines at the screenshot edges are dropped from the overlap', () => {
    const a = ['Zeile eins', 'Lieferadresse: Hauptstraße 5', '80331 München', 'Viele Gr'];
    const b = ['3331 Mür', '80331 München', 'Viele Grüße', 'Max Müller'];
    expect(joinScanParts([a, b])).toBe(
      'Zeile eins\nLieferadresse: Hauptstraße 5\n80331 München\nViele Grüße\nMax Müller',
    );
  });

  test('a short repeated line alone is not taken as overlap', () => {
    expect(joinScanParts([['Text A', 'Danke,'], ['Danke,', 'Text B']])).toBe(
      'Text A\nDanke,\nDanke,\nText B',
    );
  });

  test('parts without overlap are appended; blank lines are dropped', () => {
    expect(joinScanParts([['A1', ' ', 'A2'], ['B1']])).toBe('A1\nA2\nB1');
  });
});

describe('emailToText', () => {
  test('decodes headers, quoted-printable body and keeps the sender address', async () => {
    const eml = [
      'From: =?utf-8?Q?Max_M=C3=BCller?= <max@mueller-bau.de>',
      'To: shop@example.com',
      'Subject: =?utf-8?Q?Bestellung_Schrauben_f=C3=BCr_M=C3=BCnchen?=',
      'Date: Wed, 09 Dec 2026 14:30:00 +0100',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'Hallo,',
      'bitte 12 St=C3=BCck Schraube M8x40 an Hauptstra=C3=9Fe 5, 80331 M=C3=BCnchen.',
    ].join('\r\n');
    const result = emailToText(await PostalMime.parse(eml));
    expect(result.title).toBe('Bestellung Schrauben für München');
    expect(result.text).toContain('Von: Max Müller <max@mueller-bau.de>');
    expect(result.text).toContain('bitte 12 Stück Schraube M8x40 an Hauptstraße 5, 80331 München.');
  });

  test('HTML-only mails are converted to readable text', async () => {
    const eml = [
      'From: kunde@example.com',
      'Subject: Auftrag',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<html><head><style>p{color:red}</style></head><body><p>Bitte 3&nbsp;x Bohrer</p><div>Gr&uuml;&szlig;e<br>Anna</div></body></html>',
    ].join('\r\n');
    const result = emailToText(await PostalMime.parse(eml));
    expect(result.text).toBe('Betreff: Auftrag\nVon: kunde@example.com\n\nBitte 3 x Bohrer\nGrüße\nAnna');
  });
});

test('htmlToText resolves numeric entities and collapses blank lines', () => {
  expect(htmlToText('<p>A&#228;</p><p></p><p></p><p>&#x2013; B</p>')).toBe('Aä\n\n– B');
});
