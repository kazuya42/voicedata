# VoiceData Desktop

VoiceData Desktop ist eine native macOS-Anwendung und Menüleisten-App für Live-Meeting-Transkription, Gesprächsanalyse, Aufgaben-Management, Notizen, Terminextraktion mit direktem Apple-Kalender-Push sowie KI-gestützte Bestellerfassung.

- **Betriebsmodus:** Hintergrunddienst in der Menüleiste (`VD` / `● VD`)
- **Globales Tastenkürzel:** `⌃⌥V` (Fenster aus jeder App nach vorne holen / ausblenden)
- **Lokale Datenablage:** `~/Library/Application Support/VoiceData Desktop/`

---

## 1. Überblick

VoiceData Desktop wurde speziell für macOS (Apple Silicon, ab macOS 14.2) entwickelt. Die Anwendung läuft ressourcenschonend im Hintergrund und bietet native Integrationen für Audio-CoreAudio-Taps, Apple EventKit, Screen-Vision-OCR und native N-API-Dateierweiterungen.

| Kategorie | Beschreibung |
| :--- | :--- |
| **Plattform** | macOS (Apple Silicon, macOS 14.2+) |
| **Architektur** | Electron + Vanilla TypeScript + Native Swift/Objective-C/C++ Helper (`vendor/`) |
| **Sicherheit** | Lokale Verschlüsselung via `safeStorage` (Keychain), 100 % Offline-Modus möglich (Whisper + Ollama) |
| **Schnittstellen** | Apple Kalender, Google Kalender, Outlook 365, Slack, Microsoft Teams, n8n, Shopware 6, Shopify, TikTok Shop, HubSpot |

---

## 2. Alle Funktionsbereiche im Detail

### Live-Aufnahme & Meetings
- **Audio-Quellen:** Parallele Aufnahme von Mikrofon (`Ich`) und Systemaudio (`Teilnehmer`) via CoreAudio Tap.
- **Echtzeit-Feedback:** Live-Pegelanzeige, Audiostatus und automatischer Retry für fehlgeschlagene Audio-Segmente.
- **Nachbereitung:** Automatische KI-Zusammenfassung des Transkripts, Sprechererkennung und offline verfügbare Gesprächsstatistik.

### Aktionen aus Meetings & Transkript-Zeilen
- **Direktaktionen:** Erstellung von Aufgaben, Notizen oder Terminen direkt aus dem Gesamtkollaborationskontext oder über 1-Klick-Zeilen-Icons im Transkript.
- **Status-Markierung:** Visuelle Markierung bereits übernommener Zeilen zur Vermeidung von Doppelarbeit.

### Termin-Extraktion & Kalender-Integration
- **Parser:** Kombination aus lokalem deutschen Datums-/Uhrzeit-Parser und KI-Extraktion.
- **Zielsysteme:**
  - **Apple Kalender:** Direkter Push über den nativen EventKit-Helfer `vendor/vd-calendar`.
  - **Cloud-Kalender:** Google Kalender und Outlook 365.
  - **Export:** Standardkonformer RFC-5545 `.ics`-Export.

### Teilen & Multi-Format-Export
- **Inhaltsfilter:** *Komplett*, *Nur Zusammenfassung & To-dos* oder *Nur Transkript*.
- **Webhooks & Chat:** Slack (`mrkdwn` & Block-Kit-Webhook), Microsoft Teams (Adaptive-Card-v1.4-Webhook) und n8n-Webhook.
- **Dateiexporte:** E-Mail-Protokoll, Markdown (`.md`), Untertitel (`.srt`, `.vtt`), CSV (mit UTF-8-BOM) und JSON.

### Aufgaben-Board & Notizen
- **Kanban-Ansicht:** 3-Spalten-Board (`Neu`, `In Bearbeitung`, `Fertig`) mit Diktierfunktion und ausklappbaren Details.
- **Wartung:** Automatische 14-Tage-Bereinigung, uneingeschränkter Betrieb auch ohne aktiven KI-Key, Markdown- und Zwischenablage-Export.

### E-Mail-Import, Outlook-Drag-&-Drop & Bildschirm-OCR
- **Dateizugriff:** Natives `vendor/vd-file-promise.node` (`NSFilePromiseReceiver`-Addon) für direktes Ziehen von E-Mails und Anhängen aus Microsoft Outlook für Mac und Apple Mail.
- **E-Mail-Parsing:** `.eml`-Verarbeitung via `postal-mime`.
- **Screen-OCR:** Mehrteiliger Bildschirm-Scan über das lokale Apple Vision OCR Framework (`vendor/vd-ocr`).

### Bestellung & Transkripte
- **E-Commerce & CRM:**
  - Shopware 6 (inkl. IDs-Sync & Basic-Auth)
  - Shopify & TikTok Shop (Katalog-Sync)
  - HubSpot (Kontakt- & Deal-Verknüpfung)
  - Google Sheets (Push & Zeilenkopie)
- **Export:** CSV-Einzel- und Sammelexport sowie E-Mail-Versand.

### Lokale Spracherkennung (Whisper) & Lokale KI (Ollama)
- **Whisper (`[whisper.cpp](https://github.com/ggml-org/whisper.cpp)` mit Apple Metal):** Direkt mitgeliefertes `whisper-cli` ohne externe Installation. Unterstützte lokale Modelle mit In-App-Download (sowie automatischer Setup-Assistent in *Einstellungen*, falls noch kein Modell konfiguriert ist):
  - `base` (148 MB – besonders schnell)
  - `small` (488 MB – Standard-Empfehlung)
  - `large-v3-turbo-q5_0` (574 MB – höchste Genauigkeit für Meetings & Fachbegriffe)
  - Optional umschaltbar auf die **OpenAI Audio API**.
- **Ollama ([Ollama für macOS](https://ollama.com/download/mac) auf `http://localhost:11434`):** Für Zusammenfassungen, Aufgaben-, Termin- und Bestelldaten-Extraktion ohne Cloud und ohne API-Key. Zeigt direkte In-App-Setup-Hinweise unter *Einstellungen*.
  - **Empfohlenes Modell für 16-GB-Macs:** Läuft auf einem Apple-Silicon-Mac mit **16 GB RAM** flüssig gemeinsam mit lokalem Whisper unter Verwendung von **[`qwen2.5-coder:7b`](https://ollama.com/library/qwen2.5-coder:7b)** (`ollama pull qwen2.5-coder:7b`).
  - Alternativ werden **OpenAI** und **OpenRouter** unterstützt.

### Oberfläche, Navigation & Datenschutz
- **Themes:** Dark, Light und System-Modus mit 1-Klick-Umschalter in der Seitenleiste.
- **Navigation:** Einzeln deaktivierbare Navigationsbereiche unter *Einstellungen › Bereiche in der Navigation* (z. B. Bestellungen ausblenden).
- **Datenschutz & Security:** `safeStorage`-Keychain-Verschlüsselung für API-Schlüssel, direkte Links in die macOS-Systemeinstellungen (Mikrofon, Bildschirmaufnahme, Kalender) sowie kompletter Offline-Betrieb mit lokalem Whisper + Ollama.

---

## 3. Systemvoraussetzungen & Native Helfer (`vendor/`)

Für die Ausführung der nativen Systemfunktionen werden folgende Komponenten benötigt:

- **Hardware & OS:** Apple Silicon Mac (M1/M2/M3/M4), macOS 14.2 oder neuer.
- **Native Binaries und Helfer in `vendor/`:**
  - `vendor/whisper-cli`: Lokale Spracherkennung (gebaut via `scripts/build-whisper.sh`, optimiert für whisper.cpp Metal).
  - `vendor/vd-ocr`: Apple Vision OCR-Dienst (gebaut via `scripts/build-ocr.sh`).
  - `vendor/vd-file-promise.node`: N-API Addon für AppKit `NSFilePromiseReceiver` (gebaut via `scripts/build-file-promise.sh`).
  - `vendor/vd-calendar`: Apple EventKit Kalender-Helfer mit eingebetteter `Info.plist` (gebaut via `scripts/build-calendar.sh`).

---

## 4. Entwicklung, Tests & Release / Notarisierung

### Befehlsübersicht (`package.json`)

```bash
# Abhängigkeiten installieren
npm install

# TypeScript Typen prüfen
npm run typecheck

# Tests ausführen
npm test

# Native Helfer und Vendor-Binaries bauen
npm run vendor

# Entwicklungsumgebung starten
npm start

# Lokales Packaging (macOS)
npm run pack:mac

# Distribution / Build für macOS (inkl. Signierung & notarytool-Hinweis für Team QCXF9R86DK)
npm run dist:mac
```

### Notarisierungshinweis
Für Release-Builds (`npm run dist:mac`) wird die Apple-Notarisierung über das einmalig in der Keychain hinterlegte Profil `voicedata-notary` (`APPLE_KEYCHAIN_PROFILE`, Team `QCXF9R86DK`) ausgeführt:

```bash
xcrun notarytool store-credentials voicedata-notary \
  --apple-id <apple-id-email> --team-id QCXF9R86DK
npm run dist:mac
```
