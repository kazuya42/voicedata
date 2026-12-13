# VoiceData Desktop

macOS menu-bar companion for VoiceData. While **Meeting-Aufnahme** is on, it records the microphone
(`Ich`) and system audio (`Teilnehmer`, e.g. Zoom/Teams/Meet), transcribes live in 5–20 s chunks
and stores every meeting under `~/Library/Application Support/VoiceData Desktop/sessions/`.
Closing the window keeps it running in the menu bar (`VD` / `● VD` while recording). **⌃⌥V**
(Control+Option+V) brings the window to the front from any app and hides it again when it is
already in front. The menu bar item _Fenster öffnen_ also brings it back.

## After the meeting

A meeting ends after 5 minutes without speech or when recording is switched off. Then:

- **Summary** (_Einstellungen › Nach dem Meeting_, on by default): overview, key points by topic
  and to-dos with the configured AI (see below). Meetings with fewer than 30 words are skipped;
  any meeting can be summarized manually from its detail view.
- **Conversation statistics** (no AI, always shown): talk share, speaking time, words, pace,
  questions and longest monologue for `Ich` vs `Teilnehmer`.
- **n8n webhook** (optional): `POST` JSON to the configured URL with `event`
  (`meeting.completed` / `test`), `meeting`, `summary`, `metrics`, `transcript` and `markdown`
  (header `X-VoiceData-Event`). Sent once without retry; resend from the detail view.
  Local/LAN n8n URLs are allowed.

Summary prompts and statistics are adapted from
[call.md](https://github.com/video-db/call.md) without its VideoDB dependency.

## Aufgaben-Board

Tab _Aufgaben_: a personal board with the columns **Neu**, **In Bearbeitung** and **Fertig**.

- **From meetings:** in the meeting detail view, tick the to-dos from the summary and click
  _Ins Board übernehmen_. Cards link back to their meeting; to-dos already on the board are marked
  _im Board_ and are not added twice.
- **Manual:** type into the field in _Neu_ or click _● Einsprechen_ (dictation is transcribed into
  the field with the configured engine, max. 5 min); check the text and press Enter.
- Drag cards between and within columns, double-click to edit, × to delete. The tab shows the
  number of open tasks.
- Tasks in _Fertig_ are deleted automatically 14 days after they were finished (moving a card out
  of _Fertig_ resets that). Stored as `tasks.json` in the app data folder.

## Notizen

Tab _Notizen_: free-form notes, list on the left (last edited first, with search), editor on the
right. The first line is the title. Type or click _● Einsprechen_ (the dictation is appended as a
new line). Changes are saved automatically; _Löschen_ removes the note after a confirmation.
Stored as `notes.json` in the app data folder.

## E-Mails übernehmen (Bestellung, Notizen, Aufgaben)

All three tabs accept an email in the same ways:

- **📷 E-Mail scannen:** the window hides and the macOS area selection opens (drag a rectangle of
  any size; Space = whole window, Esc = cancel). For long emails scroll on and add more parts with
  _+ Ausschnitt_; lines repeated at the borders between parts are removed. Text recognition runs
  offline with Apple Vision (`vd-ocr`, `scripts/ocr.swift`); screenshots are deleted right after.
  Needs the _Bildschirm- & Systemaudioaufnahme_ permission (asked on first use).
- **Drag & drop:** `.eml` files (decoded with `postal-mime`: sender, subject, date, text or HTML
  body), screenshots/images (same text recognition) or selected text. Several `.eml` files at once
  → one entry per email; several images at once count as parts of one email. Emails from Apple
  Mail have to be saved as `.eml` first: select them and drag them to the Finder.
- **Text einfügen** (_Bestellung_) / **Aus Text …** (_Aufgaben_): paste copied email text.

What happens with the text:

| Tab | Result |
|---|---|
| Bestellung | AI extracts the order fields → review in the order editor (the text is stored as the transcript). Several emails → one draft per email in _Transkripte_ |
| Notizen | one new note per email; the subject becomes the title |
| Aufgaben | the AI suggests tasks per email → one selection grouped by email → added to _Neu_ |

## Orders (features of the VoiceData mobile app)

- **Bestellung:** dictate an order (max. 5 min) → transcription (local Whisper or OpenAI) → the AI
  extracts customer, address, product, quantity and an optional delivery address → review/edit with
  article autocomplete and search from the local catalog → preview for the target system →
  confirm. Targets: Shopware, Shopify, TikTok Shop (orders), HubSpot (contact + deal),
  Google Sheets (Apps Script push or copy row + open sheet), CSV (save/copy), E-Mail (draft in
  the mail app). Meetings can be turned into an order via _Als Bestellung übernehmen_.
- **Transkripte:** all dictated orders with status draft/sent; click to reopen, delete.
- **Einstellungen:** credentials for all integrations (encrypted in the macOS keychain via
  `safeStorage`), connection tests, article sync per shop, Shopware instance-ID sync.

The integrations use the same modules as the mobile app (`../src/lib`). The article catalog is
stored as `catalog.json`, orders as `orders.json` in the app data folder.

## AI provider

Summaries and order extraction use the provider chosen in _Einstellungen › KI_:

| Provider | Key | Default model |
|---|---|---|
| OpenAI | OpenAI API key | `gpt-4o-mini` |
| OpenRouter | OpenRouter API key | `openai/gpt-4o-mini` (any OpenRouter model id) |
| Ollama | none – runs locally (`http://localhost:11434`) | pick an installed model (_Installierte Modelle laden_) |

Transcription is separate (local Whisper or OpenAI `gpt-transcribe`). With local Whisper + Ollama
nothing leaves the Mac. Local models are slower (first call loads the model).

## Requirements

- Apple Silicon Mac, macOS 14.2+ (system audio via CoreAudio Tap)
- Local engine: nothing to install – the app ships its own `whisper-cli` (whisper.cpp, Metal).
  Download a model in _Einstellungen_. (`npm start` in development uses Homebrew's
  `whisper-cli` instead: `brew install whisper-cpp`.)
- Text recognition: the app ships `vd-ocr`; in development `npm start` builds it once with
  `swiftc` (Xcode Command Line Tools).
- OpenAI engine: API key with access to `gpt-transcribe`.

## Commands

```bash
npm install
npm test          # unit tests
npm run typecheck
npm start         # dev run – system audio permission is attributed to the terminal here
npm run pack:mac  # release/mac-arm64/VoiceData Desktop.app – local test build, not notarized
npm run dist:mac  # signed + notarized DMG (app and DMG stapled) and ZIP in release/
```

`pack:mac`/`dist:mac` first build `vendor/whisper-cli` from whisper.cpp v1.9.5 if it is missing
(`scripts/build-whisper.sh`; needs Xcode CLT, `cmake`, `ninja`) and `vendor/vd-ocr` from
`scripts/ocr.swift` (`scripts/build-ocr.sh`, `npm run ocr`).

### Release for other Macs

Needs the _Developer ID Application_ certificate in the keychain and notarization credentials
stored once as keychain profile `voicedata-notary`:

```bash
xcrun notarytool store-credentials voicedata-notary \
  --apple-id <apple-id-email> --team-id QCXF9R86DK
# prompts for an app-specific password (appleid.apple.com › Sign-In & Security)
npm run dist:mac
```

Ship `release/VoiceData Desktop-<version>-arm64.dmg`. On the other Mac: open the DMG, drag the
app to _Applications_, start it, allow Microphone and System Audio Recording on first recording,
download a model in _Einstellungen_. Bump `version` in `package.json` for each release.

On first start of the recording macOS asks for **Microphone** and **System Audio Recording**
(System Settings › Privacy & Security). Use headphones: on speakers the participants' voices also
reach the microphone and get transcribed twice.
