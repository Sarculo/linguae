# Decision Log (ADRs) — `linguae`

This file records every significant product and technical decision — **Approved**, **Rejected**, and **Deferred** — so that future contributors and AI agents never accidentally undo intentional constraints or re-propose rejected features.

**Rules:**
- Never delete entries, especially `Rejected` ones.
- To change an existing decision, mark the old entry `Superseded by DEC-XXX` and append a new entry referencing it.

---

### `DEC-001` — Two-Pillar Scope (Personal Dictionary + Annotated Texts)
- **Status:** Approved
- **Date:** 2026-12-30
- **Context:** The user wants making notes for language learning — especially looking up words while reading — to be as easy as possible, without bloated app features.
- **Decision:** Structure the app around exactly two core pillars: **(1) Annotated Texts** with fast click-to-lookup, and **(2) a Personal Dictionary** acting as durable word/expression storage.
- **Alternatives Considered:** General-purpose note-taking workspace (Notion/Obsidian-style blocks, canvases, journals).
- **Consequences:** All navigation, schemas, and roadmap items center on these two pillars.

---

### `DEC-002` — Flashcards / Spaced Repetition (SRS)
- **Status:** Rejected
- **Date:** 2026-12-30
- **Context:** Personal vocabulary apps often bundle Anki-like SRS review queues.
- **Decision:** **Do not build** flashcards, SRS scheduling, review queues, or streak gamification. The user explicitly stated they want Personal Dictionary storage only, not flashcards.
- **Alternatives Considered:** Built-in SM-2 / FSRS flashcard deck.
- **Consequences:** No review metadata (`due`, `interval`, `ease`) in `DictionaryEntry`. Keeps UX and sync simple.

---

### `DEC-003` — Built-In AI Chat / In-App LLM Auto-Annotation
- **Status:** Rejected
- **Date:** 2026-12-30
- **Context:** The user wants AI agents to produce complete annotated texts and vocabulary lists, which could be implemented either inside the app (API keys, chat pane) or externally via import formats.
- **Decision:** Keep AI authoring **external** to the app. **Do not build** an in-app AI chat, tutor, or LLM API integration.
- **Alternatives Considered:** Embedding an LLM API client directly inside `linguae`.
- **Consequences:** Zero API key management, zero runtime LLM costs, works with any AI agent via [formats.md](./formats.md).

---

### `DEC-004` — Dictionary-First Auto-Lookup Reader
- **Status:** Rejected
- **Date:** 2026-12-30
- **Context:** Apps like LingQ or Yomitan turn reading into continuous dictionary lookups with every word color-coded by status.
- **Decision:** **Do not make** `linguae` a dictionary-first reading app. Annotations are primarily written manually by the user or imported from AI agents; dictionaries are small, on-demand supplements.
- **Alternatives Considered:** Automatic word-status highlighting and always-on dictionary hover panes.
- **Consequences:** Keeps UI calm and manual; dictionary providers stay cleanly behind `DictionaryProvider`.

---

### `DEC-005` — Explicit-Only Annotation Attachment
- **Status:** Approved (Rejected: auto-attaching existing dictionary words)
- **Date:** 2026-12-30
- **Context:** When a word already exists in the Personal Dictionary, the app could either attach it automatically wherever it appears in any text, or only suggest/attach on explicit user action.
- **Decision:** **Never auto-attach** Personal Dictionary entries to words in a text. Annotations exist only where explicitly created or imported. Clicking an unannotated word looks up exact (and optional lemmatized) dictionary matches and lets the user **explicitly attach**.
- **Alternatives Considered:** Auto-linking every matching token across all texts.
- **Consequences:** Prevents noisy false-positive links and honors the user's rule that only needed words are annotated.

---

### `DEC-006` — Language-Scoped Personal Dictionaries
- **Status:** Approved
- **Date:** 2026-12-30
- **Context:** Identical spellings mean different things across languages (e.g., English `gift` vs. German `Gift`).
- **Decision:** Partition Personal Dictionary entries strictly by lowercase language code (`dictionaries/<lang>.json`).
- **Alternatives Considered:** Single global dictionary across all languages.
- **Consequences:** Every text, annotation lookup, dictionary view, and import batch carries an explicit `language`.

---

### `DEC-007` — Span-to-Lemma Linking with Inflection Notes in Contextual Field
- **Status:** Approved
- **Date:** 2026-12-30
- **Context:** Indo-European languages rely heavily on inflections (*went* → *go*, *ging* → *gehen*) and multi-word/separable expressions (*auf die Nerven gehen*, *fängt … an*).
- **Decision:** Each annotation attaches to a span (single word, multi-word phrase, or discontiguous multi-span via shared ID) and optionally links to a dictionary headword (`lemma`). Explanations of *how and why* the word is inflected belong in the contextual (`here`) field.
- **Alternatives Considered:** Storing separate dictionary entries for every inflected form.
- **Consequences:** Dictionary stays compact and reusable; inflection guidance stays accurate per sentence.

---

### `DEC-008` — UI Terminology: `Explanation`, `Here:`, `Details`
- **Status:** Approved (Rejected: displaying `"default"` / `"contextual"` in UI)
- **Date:** 2026-12-30
- **Context:** Internal discussion used `"default"` and `"contextual"` to describe the two explanation layers, which feels too technical/clunky in the reading interface.
- **Decision:** Never show `"default"` or `"contextual"` in the UI. Always label:
  - Dictionary meaning → **`Explanation`**
  - Occurrence-specific meaning → **`Here:`**
  - Extended dictionary metadata → **`Details`**
- **Alternatives Considered:** Showing `"Default"` and `"Contextual"` headings.
- **Consequences:** Enforceable UI copy invariant across components and tests.

---

### `DEC-009` — Pure Clean Reading by Default + Optional Highlight Toggle
- **Status:** Approved (Rejected: always-on highlights/underlines)
- **Date:** 2026-12-30
- **Context:** Visual markers on annotated words can distract from natural reading, though sometimes a learner wants to see what already has a note.
- **Decision:** Reading mode renders **pure clean text** with zero visual indicators on annotated spans by default. Provide an **optional highlight toggle** that defaults to **`OFF`**.
- **Alternatives Considered:** Always-on soft underlines or color-coded highlights.
- **Consequences:** Reading feels like reading an unannotated book; toggle state persists cleanly in preferences.

---

### `DEC-010` — Read-Only Floating Popover, Explicit `Edit`, Progressive `Details`
- **Status:** Approved
- **Date:** 2026-12-30
- **Context:** Clicking words should feel instant and accidental edits should be impossible; quick lookup shouldn't be buried in metadata.
- **Decision:**
  - Clicking a word opens a **floating popover** in **read-only mode**.
  - Quick-click view shows only the word/headword, **`Explanation`**, **`Here:`**, a **`Details`** trigger, an explicit **`Edit`** button, and a quick **`Import explanation from…`** button.
  - Opening the **Personal Dictionary** directly displays **`Explanation`** and **`Details`** together.
  - All extra fields (IPA, POS, examples, morphology, tags, notes) belong in **`Details`**.
- **Alternatives Considered:** Always-editable inline inputs in the popover; full metadata dump inside the popover; bottom-sheet-only mobile layout.
- **Consequences:** Fast scanning during reading, safe editing only when intended, clean Personal Dictionary view.

---

### `DEC-011` — Dedicated `Edit text` Mode
- **Status:** Approved (Rejected: live WYSIWYG editing while reading)
- **Date:** 2026-12-30
- **Context:** The user expects occasional text edits (fixing typos, adding paragraphs), not frequent editing while reading.
- **Decision:** Keep reading mode strictly non-editable and provide a dedicated **`Edit text`** entrance that opens the canonical `bodyMarkup` (`{{surface|id}}`) editor with validation.
- **Alternatives Considered:** Live `contentEditable` WYSIWYG editor trying to track span boundaries on every keystroke.
- **Consequences:** Dramatically simpler, bug-free anchoring and clean separation between reading and editing.

---

### `DEC-012` — `{{surface|id}}` + YAML Annotations Format
- **Status:** Approved (Rejected: character-offset JSON anchoring)
- **Date:** 2026-12-30
- **Context:** LLMs routinely make off-by-one mistakes when computing character offsets, and character offsets break easily on text edits.
- **Decision:** Use the `.linguae.md` format (YAML frontmatter + `{{surface|id}}` inline markers + `---annotations---` YAML mapping) for AI import, and store `TextDocument.bodyMarkup` directly in `{{surface|id}}` syntax internally. Repeated IDs support discontiguous phrases (`{{fängt|2}} ... {{an|2}}`).
- **Alternatives Considered:** JSON with `{ start, end }` character offsets; pure inline annotations without reusable IDs.
- **Consequences:** Human-readable, LLM-friendly, immune to offset drift, native support for split phrases.

---

### `DEC-013` — AI-Writable Personal Dictionary via Batch Import
- **Status:** Approved
- **Date:** 2026-12-30
- **Context:** The user wants AI agents to be able to write vocabulary lists to learn directly into the Personal Dictionary, not only via annotated texts.
- **Decision:** Support importing `.linguae-dict.yaml` and `.linguae-dict.json` batch files directly into a language's Personal Dictionary using the exact same merge/conflict engine as `.linguae.md`.
- **Alternatives Considered:** Requiring AI agents to wrap standalone words in dummy texts.
- **Consequences:** Single unified merge engine in `src/core/merge/`.

---

### `DEC-014` — Auto-Add Missing Entries + Local-Only Import Conflicts
- **Status:** Approved (Rejected: silently overwriting existing entries; Rejected: syncing unresolved conflicts to WebDAV)
- **Date:** 2026-12-30
- **Context:** Importing AI-authored texts or word lists may include definitions for words already in the user's carefully edited Personal Dictionary.
- **Decision:** Automatically add **missing** dictionary entries. If an incoming `explanation` differs from an existing entry, **never overwrite** it — record a **`LocalConflict`** displayed **only on that local device**, and **never sync unresolved conflicts to WebDAV**.
- **Alternatives Considered:** Silent overwrite; auto-appending conflicting definitions; syncing conflict queues across devices.
- **Consequences:** User's hand-edited entries are always protected; WebDAV files stay clean and free of transient import noise.

---

### `DEC-015` — Pluggable `DictionaryProvider` (Wiktionary API + WebDAV StarDict)
- **Status:** Approved
- **Date:** 2026-12-30
- **Context:** The user likes Wiktionary, wants StarDict files read from a designated WebDAV folder, and wants an extensible interface without turning the app into a dictionary-heavy reader.
- **Decision:** Define a clean `DictionaryProvider` interface in `src/core/dictionary/` with two planned built-in providers: (1) **Wiktionary Online API** and (2) **StarDict** files fetched from `<webdav-root>/stardict/` and cached locally. Exposed via **`Import explanation from…`**.
- **Alternatives Considered:** Hardcoded single online API; bundling huge offline dictionary databases inside the app binary.
- **Consequences:** App remains lightweight; users can bring their own StarDict dictionaries and add providers later.

---

### `DEC-016` — Option A Cross-Platform Strategy (Tauri v2 + Private iOS PWA)
- **Status:** Approved
- **Date:** 2026-12-30
- **Context:** The user wants local apps on Windows, macOS, Android, and iPhone, **without** a paid Apple Developer account (\$99/yr, avoiding iOS's 7-day free sideload expiry) and **without** a public web server.
- **Decision:** Adopt **Option A**:
  - **Shared Web Core**: TypeScript + React + Vite.
  - **Windows, macOS, Android**: Packaged with **Tauri v2** (native local storage, zero-CORS WebDAV HTTP, native Rust StarDict engine).
  - **iPhone (iOS)**: Delivered as a **Private Home Screen PWA** served privately over HTTPS (e.g., alongside the user's own WebDAV server via LAN/Tailscale/private HTTPS) with offline Service Worker + IndexedDB/OPFS.
- **Alternatives Considered:**
  - *Flutter (all native)* — Rejected due to iOS 7-day sideload expiry without a paid Apple Developer account and higher friction for rich HTML/CSS word-click popovers.
  - *Pure PWA across all 4 platforms* — Rejected in favor of Option A so desktop/Android get native storage, zero-CORS HTTP, and native Rust StarDict parsing.
  - *Public web server / SaaS hosting* — Rejected by user constraint.
- **Consequences:** Requires maintaining thin `tauri` and `web` adapters under `src/platform/`, which keeps `src/core/` completely portable and testable.

---

### `DEC-017` — Local-First Storage + WebDAV Sync Behind `SyncBackend`
- **Status:** Approved
- **Date:** 2026-12-30
- **Context:** The user already runs a good WebDAV server and may later consider a custom sync server.
- **Decision:** Keep full local storage on every device and sync via WebDAV (`meta.json`, `texts/<id>.json`, `dictionaries/<lang>.json`) behind a **`SyncBackend`** interface. Use per-file ETag sync (with conflict copies) for texts and entry-level `updatedAt`/tombstone merge for dictionaries.
- **Alternatives Considered:** Coupling domain logic directly to WebDAV calls; using a single giant JSON file for all texts and dictionaries.
- **Consequences:** Easy migration to a custom backend later; small, fast sync payloads.

---

### `DEC-018` — Offline Lemmatization
- **Status:** Deferred (Optional)
- **Date:** 2026-12-30
- **Context:** Clicking an unannotated inflected word (*went* → *go*) could benefit from automatic lemma lookup, though the user noted it is not critical because unannotated words in finished notes usually need no explanation and simple inflection hints aren't very helpful alone.
- **Decision:** **Do not prioritize or complicate the core architecture** for lemmatization. Keep an optional lightweight hook in `src/core/tokenizer/` so tiny per-language wordform→lemma tables can be added later *only if* they remain non-intrusive.
- **Alternatives Considered:** Bundling heavy NLP/spacy/WASM lemmatizers by default.
- **Consequences:** Fast app startup, small bundle size, manual headword search picker covers the core need.

---

### `DEC-019` — Indo-European Focus with Script-General Core
- **Status:** Approved
- **Date:** 2026-12-30
- **Context:** The user currently focuses on Indo-European languages, while wanting the app to stay general for the future.
- **Decision:** Design UX examples and initial defaults around Indo-European languages (inflection, multi-word phrases, separable verbs), while keeping Unicode normalization, tokenization, and data schemas **script-general** (`Intl.Segmenter` when available with Unicode regex fallback, UTF-8/NFC storage).
- **Alternatives Considered:** Hardcoding ASCII/whitespace-only tokenization rules.
- **Consequences:** Future support for non-IE languages won't require schema migrations.

---

### `DEC-020` — M1 Core Engine Tooling (`yaml`, Vitest, Strict TypeScript, Node 22 LTS)
- **Status:** Approved
- **Date:** 2026-12-30
- **Context:** Implementing M1 required choosing concrete packages for YAML parsing, testing, and TypeScript strictness without adding unnecessary bloat to `src/core/`.
- **Decision:**
  - Use the **`yaml`** npm package (`^2.7.0`) for parsing YAML frontmatter, `---annotations---` blocks, and `.linguae-dict.yaml` batches.
  - Use **Vitest** (`^3.0.0`, `environment: 'node'`) to guarantee `src/core/` remains pure TypeScript with zero browser/DOM/React/Tauri dependencies.
  - Enforce **strict TypeScript** (`strict: true`, `noUncheckedIndexedAccess: true`, `noUnusedLocals: true`, `noUnusedParameters: true`, `isolatedModules: true`).
  - Standardize local tooling on **Node.js 22 LTS** (`v22.24.0` installed).
- **Alternatives Considered:** Custom hand-rolled YAML parser (fragile for multiline `|` scalars); Jest (slower and heavier than Vitest alongside Vite).
- **Consequences:** Fast, deterministic unit tests; strict compile-time safety across all canonical models and parsers.

---

### `DEC-021` — M2–M4 Web Release Stack (`IndexedDB`, Pure-TS WebDAV XML, `fflate`, Wiktionary REST v1, `jsdom` Contract Tests)
- **Status:** Approved
- **Date:** 2026-12-30
- **Context:** Delivering a testable pre-M5 web release (`v0.4.0`) across M2 (Local-First Web App), M3 (WebDAV Sync), and M4 (Dictionary Supplements) required lightweight browser-native and Node-testable implementations while preserving strict `src/core/` purity.
- **Decision:**
  - **Local web storage**: Use native **IndexedDB** (`linguae_v1`) with dedicated isolated stores (`texts`, `dictionaries`, `local_conflicts`, `sync_meta`, `stardict_cache`, `settings`), plus a `MemoryStorage` adapter for Vitest tests.
  - **WebDAV XML parsing**: Implement a **pure TypeScript** `<multistatus>` parser (`src/core/sync/webdavXml.ts`) supporting arbitrary namespace prefixes (`D:`, `d:`, or unprefixed) with zero DOM dependency.
  - **StarDict decompression**: Use **`fflate`** (`^0.8.2`) for pure-TS `.dict.dz` / `.idx.gz` gzip decompression inside `StarDictReader`.
  - **Wiktionary endpoint**: Use the **Wiktionary REST v1** definitions API (`https://en.wiktionary.org/api/rest_v1/page/definition/{term}`) with lowercase fallback on 404 (resolving Open Question #4).
  - **UI contract tests**: Use **`jsdom`** + **Testing Library** (`@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`) scoped via `// @vitest-environment jsdom` so core tests remain strictly Node-pure.
  - **UI styling**: CSS Modules with custom properties design tokens (`src/ui/styles/tokens.css`), paper reading palette, serif reading typography, zero heavy UI kit.
- **Alternatives Considered:** `DOMParser` inside `src/core/` (breaks Node test purity); `dexie` wrapper (unnecessary extra dependency for 6 simple object stores); heavy component libraries (bloat).
- **Consequences:** Single clean `src/core/` bundle works unchanged across browser/PWA, Node Vitest, and upcoming M5 Tauri v2 shell.

---

### `DEC-022` — Shared Pure-Rust Core (`crates/linguae-core`) & Standalone Zero-WebView Desktop App (`crates/linguae-tui`)
- **Status:** Approved
- **Date:** 2026-12-30
- **Context:** Alongside the Web/PWA and Tauri v2 apps, the user explicitly requested a **complete non-web desktop application** (pure Rust TUI/CLI with zero browser, zero WebView, and zero Node.js runtime).
- **Decision:** Add a Cargo workspace (`Cargo.toml`) at the repo root containing:
  - **`crates/linguae-core`** — shared pure-Rust domain engine implementing exact `schemaVersion: 1` parity with `src/core/` (`.linguae.md`, `.linguae-dict.yaml`/`.json`, safe import + local-only `LocalConflict`, WebDAV sync via `reqwest`+`rustls`, Wiktionary REST v1, StarDict `.dict.dz` via `flate2`, and `LocalFileStorage`).
  - **`crates/linguae-tui`** — standalone desktop binary **`linguae`** providing both a full interactive **`ratatui` + `crossterm`** terminal UI (enforcing every `AGENTS.md` invariant, including pure clean reading default `OFF`, read-only popover, exact UI labels `Explanation` / `Here:` / `Details` / `Edit` / `Import explanation from…` / `Edit text`) and a scriptable **`clap`** CLI (`import`, `sync`, `texts`, `dict`, `conflicts`, `config`).
- **Alternatives Considered:** Separate duplicate logic inside Tauri only; pure-Rust GUI framework (egui/iced) requiring a second independent GUI codebase.
- **Consequences:** Desktop users get a fast standalone zero-WebView binary **and** Tauri v2 reuses `crates/linguae-core` directly for OS storage and zero-CORS HTTP. Both share the exact same OS data folder (`dirs::data_dir()/linguae`) and WebDAV schema.

---

### `DEC-023` — M5 Cross-Platform Packaging (`vite-plugin-pwa`, Tauri v2, GitHub Actions CI/Release)
- **Status:** Approved
- **Date:** 2026-12-30
- **Context:** Completing M5 requires offline iPhone Private Home Screen PWA packaging (no Apple Developer account, no public server), Tauri v2 native desktop/Android scaffolding, and automated builds for Windows (`.exe`/`.msi`), macOS (`.dmg`), Linux, and Android (`.apk`).
- **Decision:**
  - **iOS Private PWA**: Use **`vite-plugin-pwa`** (`generateSW`, `registerType: 'autoUpdate'`, standalone manifest, branded icons, `navigator.storage.persist()`) with self-hosting instructions in [pwa-hosting.md](./pwa-hosting.md).
  - **Tauri v2 Shell (`src-tauri/`)**: Minimal Rust host registering native `reqwest` HTTP proxy (zero CORS) and `LocalFileStorage` commands reused directly from `crates/linguae-core`, paired with `src/platform/tauri/` (`TauriStorage`, `TauriHttp`). Auto-selected at runtime via `isTauriRuntime()`.
  - **CI & Releases**: Add `.github/workflows/ci.yml` (web + Rust workspace verification on push/PR) and `.github/workflows/release.yml` (building standalone `linguae` TUI/CLI binaries, Tauri desktop installers, Android `.apk`, and `linguae-pwa-dist.tar.gz` on `v*` tags / manual dispatch).
- **Alternatives Considered:** Manual local builds on each target OS only; requiring a paid Apple Developer account for native iOS builds.
- **Consequences:** Every target platform builds reproducibly without locking the user into paid app stores or public cloud hosting.

---

### `DEC-024` — Post-`v1.0.0` UX Refinements (Multi-File Import, Draggable Popover, Formal Title Case)
- **Status:** Approved
- **Date:** 2026-12-31
- **Context:** After testing `v1.0.0` on Windows, the user requested three refinements: (1) multi-file accumulating import with custom English button (avoiding OS-localized `选择文件`/`未选择文件` from native `<input type="file">`), no `Source Label`, no `(Optional)`, single-file on-click `Contents` preview, and a separate `Paste Contents` block; (2) draggable reading popover; and (3) consistent, formal Title Case capitalization across UI headings, labels, and buttons.
- **Decision:**
  - Hide the native `<input type="file" multiple>` behind a custom English **`Select Files`** button, accumulate selections across multiple dialog opens, list files with **`×`** remove buttons, show **`Contents`** only for the single clicked file, remove `Source Label` and `(Optional)`, and separate **`Paste Contents`** into its own card below for both import modes.
  - Enable pointer-drag repositioning on the reading **`FloatingPopover`** via its header bar (clamped to viewport, resetting anchor when clicking a new word).
  - Standardize UI headings, labels, tabs, and buttons across Web/Tauri and TUI to formal **Title Case** (`Import Explanation From…`, `Edit Text`, `New Text`, `Save Settings`, etc.), keeping full sentences in sentence case and continuing to prohibit `"default"` / `"contextual"`.
- **Alternatives Considered:** Relying on native `<input type="file">` (rejected because OS locale forces Chinese text on Chinese Windows systems).
- **Consequences:** Consistent English UI regardless of OS locale, smoother batch AI-note imports, and ergonomic reading popover placement.

---

### `DEC-025` — Built-In SHA-256-Verified Self-Updater (`v1.0.1`)
- **Status:** Approved
- **Date:** 2026-12-31
- **Context:** The user wants to update **linguae** from inside the app without manually visiting GitHub Releases every time.
- **Decision:** Implement a shared pure-Rust updater in `crates/linguae-core/src/updater.rs` targeting GitHub Releases (`/repos/{owner}/{repo}/releases/latest`):
  - **SHA-256 integrity verification**: Verify downloaded asset bytes against GitHub's `digest` (`sha256:...`) or the release's `SHA256SUMS.txt` asset before replacing/launching anything; abort immediately on mismatch.
  - **Private repo support**: Accept an optional read-only GitHub token stored strictly in `local/credentials.json` (mode `0600` on Unix, never synced to WebDAV). Never hardcode tokens.
  - **Tauri Desktop GUI**: Checks on startup when enabled (silent when offline), shows an `Update vX.Y.Z` nav pill, and provides **Settings → App Updates** (`Check for Updates` / `Download & Install vX.Y.Z`).
  - **Standalone TUI/CLI**: `linguae update` (and `linguae update --check`) downloads, verifies SHA-256, and replaces the running binary (renaming aside `.exe.old` on Windows and cleaning it up on next launch).
  - **Release Hygiene**: `.github/workflows/release.yml` filters out `linuxdeploy-*.AppImage` tools and generates `SHA256SUMS.txt` for every release.
- **Alternatives Considered:** Third-party auto-update SaaS; unverified raw binary downloads; committing a GitHub token.
- **Consequences:** Zero-friction updates across Windows, macOS, and Linux for both GUI and standalone TUI/CLI while keeping WebDAV and private repo credentials strictly local.

---

### `DEC-026` — `Linguae` Display Name, Tauri Service Worker Eviction, and Windows Uninstaller Fixes (`v1.0.2`)
- **Status:** Approved
- **Date:** 2026-12-31
- **Context:** After installing `v1.0.1` on Windows, the user reported three issues: (1) project display name should be capitalized **`Linguae`** instead of `"linguae"`; (2) the Windows `"Uninstall linguae"` executable/shortcut left the actual app `.exe` behind (suspecting custom install directory handling); and (3) after installing `v1.0.1`, the UI appeared completely identical to `v1.0.0`.
- **Root Causes Identified:**
  1. **Stale Service Worker inside Tauri WebView2 (`v1.0.1` looked identical to `v1.0.0`)**: `vite.config.ts` unconditionally enabled `vite-plugin-pwa` (`registerType: 'autoUpdate'`, Workbox precaching all HTML/JS/CSS into `dist/sw.js`). Tauri bundled `dist/sw.js` and `registerSW.js` inside the desktop binary, so WebView2 registered the `v1.0.0` Service Worker on `http://tauri.localhost/` and kept serving cached `v1.0.0` assets even after upgrading the executable.
  2. **Windows MSI/NSIS Uninstaller Leaving Binary Behind**: Tauri's default WiX `main.wxs` template lacked `Secure="yes"` on `INSTALLDIR` (needed for custom install paths across UAC elevation), lacked a `CloseRunningApp` action to terminate lingering processes before file removal, and did not explicitly remove orphaned `linguae-tauri.exe` (when `mainBinaryName` was unset, Tauri bundled `linguae-tauri.exe` from `src-tauri/Cargo.toml`). NSIS hooks also lacked explicit legacy-binary cleanup and `SetOutPath "$TEMP"` to unlock `$INSTDIR`.
  3. **CI Android Job**: `android-actions/setup-android@v3` failed on `ubuntu-latest` looking for deprecated package `tools`, marking the overall Release workflow red even though desktop and PWA builds succeeded.
- **Decision:**
  - **Display Branding**: Capitalize all user-facing names, window titles, PWA manifest (`name`/`short_name`), installer names (`productName: "Linguae"`, `mainBinaryName: "Linguae"`), TUI title, and docs to **`Linguae`**. Keep all internal compatibility identifiers (`dev.linguae.app`, `linguae_v1`, `meta.json` `"app": "linguae"`, `/linguae/`, `Sarculo/linguae`, `.linguae.md`, CLI binary `linguae`, OS data dir `linguae`) unchanged so existing data and WebDAV sync remain 100% compatible.
  - **Pinned MSI `UpgradeCode`**: Explicitly pin `bundle.windows.wix.upgradeCode` to `a2ec6029-1f04-5ae4-8e14-d830f17e9cfc` (UUID v5 of `"linguae.exe.app.x64"` under `NAMESPACE_DNS`) so upgrading from `linguae` (`v1.0.0`/`v1.0.1`) to `Linguae` (`v1.0.2`) upgrades cleanly in-place without duplicate Windows entries.
  - **Disable PWA SW in Tauri + Three-Layer Auto-Eviction**: Skip `VitePWA` whenever `TAURI_ENV_PLATFORM` or `VITE_DISABLE_PWA=true` is set, emit a self-destructing `sw.js` that clears caches and unregisters itself, unregister any existing Service Workers + clear caches in `src/main.tsx` under `isTauriRuntime()`, and inject `LEGACY_SW_CLEANUP_JS` via Tauri's `on_page_load` hook so even an existing `v1.0.0`/`v1.0.1` WebView2 cache auto-heals on first launch of `v1.0.2`.
  - **Windows Uninstaller Fixes**: Override `src-tauri/windows/main.wxs` (with `INSTALLDIR Secure="yes"`, standard WiX `CloseRunningApp` `taskkill.exe`, and explicit `<RemoveFile>` rules for `linguae-tauri.exe`, `linguae.exe`, and `Linguae.exe`) and add `src-tauri/windows/installer-hooks.nsh` (with `SetOutPath "$TEMP"`, legacy binary deletion, and `RMDir "$INSTDIR"`).
  - **Updater Case-Insensitivity**: Match desktop release asset prefixes case-insensitively (`linguae_`) in `crates/linguae-core/src/updater.rs` so both `Linguae_1.0.2_*` and legacy `linguae_1.0.1_*` assets are recognized.
- **Alternatives Considered:** Changing `identifier` or WebDAV paths (rejected — breaks existing local user data and sync); using `WixUtilExtension` in `main.wxs` (rejected — Tauri bundler does not pass `-ext WixUtilExtension`); telling users to manually delete `%LOCALAPPDATA%\dev.linguae.app\EBWebView` (rejected — poor UX compared to automatic one-shot eviction).
- **Consequences:** Existing `v1.0.0`/`v1.0.1` installs migrate seamlessly to `Linguae` `v1.0.2`, never get trapped on stale Service Worker caches, and uninstall cleanly from custom directories.

---

### `DEC-027` — General `Notes` with Footnote Citations (`*`) & Unannotated Word Popover UX Fixes
- **Status:** Approved
- **Date:** 2026-12-31
- **Context:** After upgrading to `Linguae` `v1.0.2`, the user requested two sets of improvements:
  1. A dedicated **`Notes`** collection (like Personal Dictionary, synced & cached locally, containing only **`Header`** and **`Content`**) that can be cited positionally inside texts via a clickable superscript **`*`** inserted via a fixed **`Note`** button in Reading Mode (not attached to the word itself so editing/deleting the word preserves the citation).
  2. Word popover UX refinements (`2a`–`2f`): remove `"Not annotated yet. No..."` helper copy; rename **`Headword (Lemma)`** → **`Headword`**; open unannotated words directly in the **`Add Note`** menu with **`Link Existing Headword`** at the bottom; default blank `Headword` to the currently selected word on save (fixing lost explanations); remove placeholders from **`Explanation`** and **`Here:`**; and replace auto-popping dropdown/datalist menus with explicit right-side triangle buttons (`▾` / `▴`).
- **Decision:**
  - **Notes Storage & Sync**: Add `NoteItem` (`schemaVersion: 1`, `id`, `header`, `content`, `createdAt`, `updatedAt`, `deletedAt`) synced to `<webdav-root>/notes/<id>.json` (same ETag + conflict-copy model as texts) and stored locally in IndexedDB `notes` store (`DB_VERSION = 2`), `MemoryStorage`, and `LocalFileStorage` (`notes/<id>.json`) across both TS and Rust (`crates/linguae-core`, `src-tauri/`).
  - **Position-Based Footnote Markup (`[^id]`)**: Extend `bodyMarkup` parsing/serialization in both TS and Rust with `[^<id>]` (`NoteCitationToken`, contributing `0` plain-text characters, escaped as `\[^`), mapped via `TextDocument.noteCitations[id] = { noteId?, createdAt, updatedAt }`. Placing `[^n1]` directly after a word keeps it outside `{{surface|id}}` spans so word edits/removals never break the citation.
  - **Fixed Reader `* Note` Button & Footnote Popover**: Keep a fixed-position **`* Note`** button in the bottom-right corner of `ReaderView`. Clicking it arms note-insertion mode; clicking any word places a raised clickable pill **`*`** marker directly after that word and automatically opens the draggable **`NoteCitationPopover`** (`New Note` / `Attach Existing Note`).
  - **Word Popover Refinements (`2a`–`2f`)**:
    - Annotated words remain read-only by default (`DEC-010`).
    - Unannotated words open directly into the **`Add Note`** form (keeping any exact Personal Dictionary match card with explicit **`Attach`** at the top to preserve `DEC-005`), with **`Link Existing Headword`** appended at the bottom.
    - **`Headword`** label replaces `Headword (Lemma)`, `<datalist>` is removed, `autoComplete="off"` is set on both `Headword` and `Link Existing Headword`, and explicit right-side triangle buttons (`▾` / `▴`) control the stored lists.
    - Blank `Headword` defaults to `target.surface.trim()` on save, preventing lost `Explanation`/`Details` entries.
    - Placeholder text is removed from `Explanation`, `Here:`, and `Headword`.
- **Consequences:** General grammar/background/reading notes stay cleanly decoupled from word definitions, remain synced across devices, and survive word edits. Unannotated word annotation is faster and eliminates the lost-explanation bug.

---

### `DEC-028` — Floating Phrase-Annotation Hint & Configurable Shortcut
- **Status:** Approved
- **Date:** 2026-12-31
- **Context:** When selecting multiple words in Reading Mode, the inline `"Selected …"` bar pushed article content down. The user asked to remove that inline alert, display an independent floating hint (`Press Enter to annotate`), trigger phrase annotation via that keyboard shortcut, and make the shortcut configurable in **Settings**.
- **Decision:**
  - Remove the inline `.selectionBar` above the reading body in `ReaderView`.
  - Render an independent fixed floating pill (`Press <Shortcut> to annotate`, `pointer-events: none`, bottom-center so it never collides with the bottom-right `* Note` button) whenever a multi-word phrase is selected and no popover is open.
  - Pressing the configured shortcut (default `Enter`) opens the `Add Note` popover for the selected phrase and clears the selection; `Escape` or collapsing the selection dismisses the hint.
  - Persist `annotatePhraseShortcut` in `AppSettings` (TS + Rust `linguae-core`, default `"Enter"`), configurable under **Settings → Reading Preferences** via a key-capture input (`Annotate Selected Phrase Shortcut`) with a **`Reset`** button.
- **Consequences:** Selecting phrases no longer shifts reading layout and supports fast keyboard-driven annotation with user-customizable bindings.

---

### `DEC-029` — AI Import Formats for Notes (`---notes---` & `.linguae-notes.yaml` / `.json`) (`v1.1.1`)
- **Status:** Approved
- **Date:** 2026-12-31
- **Context:** With the **`Notes`** feature and position-based `[^id]` footnote citations shipped in `v1.1.0`, the user asked to update the AI authoring instructions to cover Notes and ship a new release.
- **Decision:**
  - Extend `.linguae.md` parsing in both TypeScript (`src/core/importers/textImporter.ts`) and Rust (`crates/linguae-core/src/importers.rs`) to accept an optional `---notes---` YAML block keyed by citation ID (`header` + optional `content`), supporting either block order alongside `---annotations---` and cross-checking all `[^id]` markers via `validateMarkupAgainstAnnotations` / `validate_markup_against_annotations_and_notes`.
  - Add standalone Notes batch parsing (`parseNotesBatchFile` / `parse_notes_batch_file`) for `.linguae-notes.yaml` / `.json` (`{ notes: [{ header, content }] }`), wired into **`ImportView`** (`Notes Batch (.yaml / .json)` tab), `AppContext`, and the Rust CLI (`linguae import --kind notes` + auto-detection).
  - Deduplicate safely without overwriting existing user notes: reuse an existing active note only when both `header` (case-insensitive trimmed) and `content` (trimmed) match; otherwise create a new `NoteItem`.
  - Update [ai-authoring-instructions.md](./ai-authoring-instructions.md) and [formats.md](./formats.md) with full rules, examples, self-checks, and prompt template covering Notes.
- **Consequences:** External AI agents can author both inline footnote-cited Notes inside `.linguae.md` and standalone Notes batches cleanly with zero manual wiring.
