# VoiceData

Sprach-zu-Daten-, Meeting-, Organizer- und Bestellerfassungs-Suite für **macOS (`VoiceData Desktop`)** und **Mobilgeräte (`Expo / React Native` für iOS & Android)**.

VoiceData nimmt Meetings, Sprachmemos, Diktate, E-Mails und Bildschirm-Ausschnitte auf, transkribiert lokal auf dem Gerät (`whisper.cpp` Metal auf Apple Silicon, 100 % offline möglich) oder per OpenAI API und wandelt Sprache wie Text direkt in **Meeting-Protokolle, Aufgaben, Notizen, Kalendereinträge und strukturierte E-Commerce-/CRM-Bestellungen** um.

---

## 1. Repository-Struktur

- `desktop/` – Native **macOS Desktop- & Menüleisten-App** (Electron, TypeScript, Swift Vision OCR, Swift EventKit Kalender-Helfer, Objective-C AppKit `NSFilePromiseReceiver` Addon, lokales `whisper-cli` mit Metal-Beschleunigung).
- `src/lib/` & `App.tsx` – **Mobile App (Expo / React Native)** sowie gemeinsam genutzte KI-, Katalog- und Shop-/CRM-Integrationsmodule (`Shopware 6`, `Shopify`, `TikTok Shop`, `HubSpot`, `Google Sheets`, `CSV`, `E-Mail`).

---

## 2. Alle Funktionen im Überblick (`VoiceData Desktop` für macOS)

### Live-Meeting-Aufnahme & Menüleisten-Betrieb
- **Mehrkanal-Aufnahme**: Gleichzeitige Mehrkanal-Aufnahme von **Mikrofon (`Ich`)** und **Systemaudio (`Teilnehmer`**, z. B. Zoom, Microsoft Teams, Google Meet, Telefonate) ab macOS 14.2 via CoreAudio Tap.
- **Echtzeit-Pegel & Timecode**: Live-Pegelanzeigen (16 kHz PCM RMS) für beide Kanäle, laufender Timecode und Live-Transkription in 5–20-Sekunden-Sprachsegmenten.
- **Menüleiste & Global Shortcut**: Weiterbetrieb im Hintergrund über die macOS-Menüleiste (`VD` / `● VD`) beim Schließen des Fensters; globales Tastenkürzel **`⌃⌥V`** zum schnellen Ein- und Ausblenden aus jeder App.
- **Sicherheits- & Pausenlogik**: Automatisches Abschließen von Meetings nach 5 Minuten Sprechpause oder beim Stoppen; fehlgeschlagene Segmente speichern ihr WAV-Audio lokal zum späteren **Erneut transkribieren**.

### KI-Zusammenfassung & Gesprächsstatistik
- **Zusammenfassung**: Automatische oder manuelle Meeting-Zusammenfassung mit **Kurzüberblick**, thematisch gruppierten **Kernpunkten** und konkreten **To-dos / Action Items**.
- **Gesprächsstatistik**: Offline berechnete Statistiken ohne KI (Sprechanteil in `%`, Sprechzeit, Wortanzahl, Sprechtempo in `Wörter/min`, gestellte Fragen und längster Monolog im Vergleich `Ich` vs. `Teilnehmer`).

### Aktionen direkt aus Meeting-Mitschnitten (Gesamt-Meeting & einzelne Sätze)
- **Aufgaben erstellen**: Extrahiert per KI auswählbare Aufgaben aus dem Transkript (oder legt ohne KI direkt eine Aufgabe mit ausklappbarem Transkripttext an) inkl. Rückverlinkung zum Ursprungs-Meeting sowie 1-Klick-Übernahme pro einzelner Transkript-Zeile.
- **Notiz erstellen**: Wandelt das gesamte Meeting (Titel, Zeitfenster, Zusammenfassung, Kernpunkte, To-dos, Transkript) oder einzelne Aussagen per 1-Klick in eine Notiz um.
- **Termine erkennen & Kalender-Push**: Erkennt vereinbarte Folgetermine und relative Zeitangaben (*„nächsten Freitag um 14:30 Uhr“*) anhand des Meeting-Datums (mit KI oder lokalem Offline-Datums-/Zeit-Parser).
- **Als Bestellung übernehmen**: Extrahiert Kundendaten, Rechnungs-/Lieferanschrift und Artikel direkt aus einem aufgezeichneten Kundengespräch.

### Kalender-Integration & Direkt-Push
- **Apple Kalender**: Direkter 1-Klick-Push über nativen macOS-`EventKit`-Helfer (`vd-calendar`) inkl. Auswahl aller beschreibbaren iCloud-, Exchange- und lokalen Kalender.
- **Web-Vorlagen**: **Google Kalender** & **Microsoft Outlook (`Outlook 365` und `Outlook.com`)** per 1-Klick-Web-Vorlage.
- **Universeller `.ics`-Export**: RFC-5545-Export zum Speichern oder direkten Öffnen in Standard-Kalender-Apps (Apple Kalender, lokales Outlook für Mac/Windows, Thunderbird, Proton, Nextcloud) – auch für mehrere Termine gleichzeitig.

### Teilen & Multi-Format-Export für Transkripte & Protokolle
- **Inhaltsfilter**: **Komplett**, **Nur Zusammenfassung & To-dos** oder **Nur Transkript** mit Live-Vorschau; erledigte Aufgaben aus dem Board werden automatisch als abgehakt (`[x]` / `☑`) exportiert.
- **Slack**: Echtes Slack-`mrkdwn` für die Zwischenablage sowie **1-Klick-Direktversand per Slack Incoming Webhook (Block Kit)**.
- **Microsoft Teams**: Teams-Formatierung zum Kopieren sowie **1-Klick-Direktversand als Adaptive Card v1.4** (Teams Workflows / Power Automate & Incoming Webhooks).
- **n8n / Automation-Webhook**: Automatischer oder manueller JSON-Webhook (`meeting.completed` / `test`) mit Metadaten, Zusammenfassung, Statistik, Segmenten und Markdown (`X-VoiceData-Event`).
- **E-Mail-Protokoll**: Direktes Öffnen als E-Mail-Entwurf (`mailto:`) oder Kopieren.
- **Markdown (`.md`)**: Für Notion, Obsidian, Confluence und GitHub.
- **Video-Untertitel (`.srt` & `.vtt`)**: Millisekundengenaue SubRip- und WebVTT-Untertitel mit Sprecher-Tags für Premiere, Final Cut, DaVinci Resolve, Loom & YouTube.
- **Daten & Tabellen (`.csv` & `.json`)**: Excel-kompatible UTF-8-BOM-CSV mit Sprecher-Zeitstempeln sowie strukturiertes JSON.

### Aufgaben-Board (Kanban)
- **Spalten & Drag & Drop**: Drei Spalten (**Neu**, **In Bearbeitung**, **Fertig**) mit Drag & Drop, Inline-Bearbeitung per Doppelklick, Spracheingabe (*Einsprechen*) und ausklappbarem Quell-/E-Mail-Text.
- **Verwaltung**: Meeting-Rückverlinkung, Zähler offener Aufgaben in der Seitenleiste, automatisches Aufräumen erledigter Aufgaben nach 14 Tagen sowie **Kopieren / Markdown-Export**.
- **Ohne KI-Zwang**: Funktioniert vollständig mit und ohne KI-API-Key (direktes Anlegen beim Hereinziehen von E-Mails ohne API-Key-Zwang).

### Notizen
- Freitext-Notizen mit Volltextsuche, automatischem Speichern, Diktat-Anhängen per Mikrofon, E-Mail-/Scan-Import sowie **Kopieren / Markdown-Export**.

### E-Mail-Import, Direktes Outlook-Drag-&-Drop & Bildschirm-OCR
- **Outlook & Mail Drag & Drop**: Direktes Hineinziehen aus Microsoft Outlook für Mac, Apple Mail und Finder dank nativem AppKit-`NSFilePromiseReceiver`-Addon (`vd-file-promise.node`) + `.eml`-Parser (`postal-mime`).
- **OCR-Scanner**: Mehrteilige Bereichsaufnahme für lange E-Mails mit automatischer Duplikat-Zeilenentfernung an den Übergängen und **100 % lokaler Offline-Texterkennung über Apple Vision (`vd-ocr`)**.
- **Import-Ziele**: Import wahlweise in **Bestellung**, **Aufgaben** oder **Notizen** (inkl. Massenimport mehrerer `.eml`-Dateien).

### Sprach-Bestellerfassung & Shop-/CRM-Integrationen (Desktop & Mobil-App)
- **Erfassung**: Sprachdiktat (bis 5 Min.), E-Mail-Scan oder Meeting-Übernahme mit KI-Extraktion von Kunde, E-Mail, Straße, PLZ, Ort, abweichender Lieferadresse, Artikelbezeichnung, Artikelnummer und Menge.
- **Katalog**: Lokaler Artikelkatalog mit Live-Autovervollständigung und Artikelsuche.
- **Unterstützte Zielsysteme**:
  - **Shopware 6**: OAuth2 Admin-API, automatischer Instanz-ID-Sync, Katalog-Sync, Kunden- & Bestellanlage, optionaler HTTP-Basic-Auth-Schutz.
  - **Shopify**: Admin API, Varianten-/Katalog-Sync, Kundensuche & Bestellanlage.
  - **TikTok Shop**: Open API v2 mit HMAC-SHA256-Signierung für Shop-Prüfung & Produktkatalog-Sync; Bestellexport über CSV/Sheets/E-Mail.
  - **HubSpot CRM**: CRM v3/v4 (Kontakt anlegen/aktualisieren + Deal in Standard-Pipeline erstellen & verknüpfen).
  - **Google Sheets**: Direkt-Push per Google Apps Script, Tab-Zeile kopieren, Sheet im Browser öffnen.
  - **CSV-Export**: Inkl. Artikelnummer, UTF-8-BOM für Excel, Einzel- & Sammel-Export aller Transkripte.
  - **E-Mail-Bestellentwurf**: `mailto:` + Zwischenablage.

### KI-Provider, Datenschutz & Oberfläche
- **Transkriptions-Engines**: Lokal & offline via `whisper.cpp` (`base`, `small`, `large-v3-turbo-q5_0` mit In-App-Download) oder **OpenAI Audio API**.
- **KI-Provider**: **OpenAI**, **OpenRouter** (freie Modellwahl) oder **100 % lokal & kostenlos über Ollama** (`http://localhost:11434`). Mit lokalem Whisper + Ollama verlässt kein einziges Wort den Mac.
- **Sicherheit**: Verschlüsselte Ablage aller API-Keys und Shop-Zugangsdaten über die macOS Keychain (`Electron safeStorage`) bzw. `expo-secure-store` auf Mobilgeräten.
- **Oberfläche**: **Dark Mode, Light Mode & macOS-Systemmodus** (1-Klick-Umschalter in der Seitenleiste), **einzeln abschaltbare Navigationsbereiche** (z. B. Ausblenden von Bestellungen) sowie direkte **Systemeinstellungen-Links** bei fehlenden Berechtigungen.

---

## 3. Schnellstart & Build-Befehle

### macOS Desktop-App (`desktop/`)
Voraussetzungen: macOS Apple Silicon ab macOS 14.2, Node.js.

```bash
cd desktop
npm install
npm start          # Entwicklungsumgebung starten
npm test           # Unit-Tests ausführen
npm run typecheck  # TypeScript prüfen
```

Für den Produktions-Build (signierte macOS `.app` bzw. notarisierte `.dmg` / `.zip`):
```bash
npm run pack:mac   # Lokales App-Bundle unter desktop/release/mac-arm64/
npm run dist:mac   # Signiertes & notarisiertes DMG + ZIP
```

### Mobile App (Expo / React Native im Root-Verzeichnis)
Voraussetzungen: Node.js, Expo CLI.

```bash
npm install
npx expo start
```
Beachten Sie hierbei die Expo-Dokumentation für versionierte Setups.
