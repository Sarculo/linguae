# Status & Roadmap — Linguae

**Last Updated:** 2026-12-31
**Current Phase:** **`v1.1.1`** — Floating phrase-annotation shortcut (`DEC-028`) and AI-authored Notes import (`---notes---` & `.linguae-notes.yaml`/`.json`, `DEC-029`)

## 1. Current Status

### Completed
- Product discovery and architecture alignment with the user.
- Repository at `/root/.gemini/antigravity/scratch/linguae` on branch `main`, pushed to `https://github.com/Sarculo/linguae` (`PRIVATE`).
- Complete documentation suite maintained in sync with code:
  - [AGENTS.md](../AGENTS.md)
  - [README.md](../README.md)
  - [vision.md](./vision.md)
  - [product-spec.md](./product-spec.md)
  - [architecture.md](./architecture.md)
  - [formats.md](./formats.md)
  - [pwa-hosting.md](./pwa-hosting.md)
  - [decisions.md](./decisions.md) (`DEC-001`–`DEC-029`)
  - [status-and-roadmap.md](./status-and-roadmap.md)
- **M1 — Core Engine & Formats** (`src/core/`): models, normalizer, `{{surface|id}}` parser/serializer/validator/editor, script-general tokenizer, `.linguae.md` & `.linguae-dict.yaml`/`.json` importers, safe-import + local-only conflict engine, entry-level sync merge.
- **M2 — Local-First Web App** (`src/platform/`, `src/ui/`): IndexedDB (`linguae_v1`) & `MemoryStorage` adapters, CSS Modules paper theme, all 7 views + `FloatingPopover` + sample German text loader.
- **M3 — WebDAV Sync** (`src/core/sync/`, `SettingsView`): `SyncBackend` interface, pure-TS namespace-agnostic WebDAV XML parser, `WebDavSyncBackend`, `runSync` (per-text ETag + conflict-copy preservation, entry-level dictionary merge, strict exclusion of `LocalConflict` records & credentials).
- **M4 — Dictionary Supplements** (`src/core/dictionary/`, `DictionaryLookupDrawer`): `DictionaryProviderRegistry`, `WiktionaryProvider` (REST v1 API), pure-TS `StarDictReader` (`.ifo`, `.idx`/`.idx.gz`, `.dict`/`.dict.dz` via `fflate`), `StarDictProvider` cached from WebDAV `<webdav-root>/stardict/`.
- **M5 — Tauri v2, Private iOS PWA, Standalone Pure-Rust Desktop App & CI/Release**:
  - **Shared pure-Rust core** (`crates/linguae-core`): exact `schemaVersion: 1` parity with `src/core/`, `LocalFileStorage` (with strictly isolated `local/conflicts.json` & `0600` `local/credentials.json`), WebDAV sync (`reqwest`+`rustls`), Wiktionary REST v1, StarDict `.dict.dz` (`flate2`).
  - **Standalone zero-WebView desktop app** (`crates/linguae-tui` → `target/release/linguae`, 9.5 MB release binary): interactive `ratatui` TUI + scriptable `clap` CLI sharing `linguae-core` and OS data directory (`dirs::data_dir()/linguae`).
  - **Tauri v2 shell** (`src-tauri/` + `src/platform/tauri/`): reuses `crates/linguae-core` for native `LocalFileStorage` and zero-CORS HTTP proxy across Windows, macOS, Linux, and Android.
  - **Private Home Screen PWA** (`vite-plugin-pwa`, branded SVG/PNG/ICO icons, `navigator.storage.persist()`, [pwa-hosting.md](./pwa-hosting.md)).
  - **GitHub Actions** (`.github/workflows/ci.yml` & `release.yml`): automated CI checks + release artifacts for standalone `linguae` TUI/CLI binaries, Tauri desktop installers (`.exe`/`.msi`/`.dmg`/`.AppImage`/`.deb`), Android `.apk`, and `linguae-pwa-dist.tar.gz`.
- **Post-`v1.0.0` updates (`v1.0.1`–`v1.0.2`)**:
  - Multi-file accumulating Import view (`Select Files`, `×` remove buttons, single-file `Contents` preview, separate `Paste Contents`), draggable reading `FloatingPopover`, and formal Title Case labels (`DEC-024`).
  - Shared SHA-256-verified GitHub Releases updater in `crates/linguae-core/src/updater.rs` for Tauri Desktop GUI and standalone `linguae update` CLI (`DEC-025`).
  - Capitalized **`Linguae`** display branding across web/PWA, Tauri, TUI/CLI, and docs while preserving backward-compatible internal IDs and pinned MSI `UpgradeCode` (`DEC-026`).
  - Disabled `VitePWA` inside Tauri builds with three-layer legacy Service Worker + Cache Storage eviction (`sw.js`, `src/main.tsx`, `src-tauri/src/lib.rs` `on_page_load`) so upgrades never serve stale WebView2 caches (`DEC-026`).
  - Custom Windows WiX `src-tauri/windows/main.wxs` and NSIS `src-tauri/windows/installer-hooks.nsh` fixing custom-dir uninstall, active process termination, and legacy `linguae-tauri.exe` cleanup (`DEC-026`).
  - Case-insensitive desktop asset matching in `updater.rs` (`Linguae_*` and `linguae_*`).
  - Fixed Android CI job in `.github/workflows/release.yml` by replacing deprecated `android-actions/setup-android@v3` with the preinstalled `sdkmanager`.
- **`v1.1.0` (`DEC-027`)**:
  - General **`Notes`** collection (`Header` + `Content`, synced & locally cached via `<webdav-root>/notes/<id>.json`, IndexedDB `DB_VERSION = 2`, `LocalFileStorage`, Tauri IPC, and `NotesView`).
  - Position-based `[^id]` footnote citations across TS and Rust (`markup`, `editor`, `validator`, `TUI`), fixed-position **`* Note`** button in `ReaderView`, clickable superscript **`*`** pill markers, and draggable **`NoteCitationPopover`** (`New Note` / `Attach Existing Note`).
  - Word popover UX fixes (`2a`–`2f`): removed `"Not annotated yet"` copy, renamed `Headword (Lemma)` → `Headword`, unannotated words open directly into `Add Note` with `Link Existing Headword` at bottom, blank `Headword` defaults to selected word on save, removed `Explanation`/`Here:` placeholders, and replaced auto-popping lists with explicit right-side triangle buttons (`▾` / `▴`).
- **`v1.1.1` (`DEC-028`, `DEC-029`)**:
  - Replaced inline `"Selected …"` alert bar in `ReaderView` with an independent fixed bottom-center floating hint (`Press <Shortcut> to annotate`).
  - Added configurable `annotatePhraseShortcut` in `AppSettings` (TS + Rust, default `"Enter"`), adjustable in **Settings → Reading Preferences** via key-capture input + `Reset`.
  - Added AI-authored Notes import support: optional `---notes---` block in `.linguae.md` (TS + Rust + CLI) and standalone `.linguae-notes.yaml`/`.json` batch importer (`parseNotesBatchFile` / `parse_notes_batch_file`), **`Notes Batch (.yaml / .json)`** tab in `ImportView`, safe deduplication without overwriting existing notes, and updated [ai-authoring-instructions.md](./ai-authoring-instructions.md) & [formats.md](./formats.md).
- **Verified (`v1.1.1`):**
  - Web/PWA: `npm run typecheck` (0 errors), `npm test` (**9/9 files, 54/54 tests passing**), `npm run build` (PWA clean), and `VITE_DISABLE_PWA=true npm run build` (clean Tauri build, no `registerSW.js`).
  - Rust workspace: `cargo test --offline --workspace` (**9/9 tests passing**: 7 in `linguae-core`, 2 in `linguae-tui`) and `cargo check --offline --workspace` (0 warnings, including `src-tauri`).

## 2. Environment Prerequisites

As of 2026-12-30:
- **Web / PWA / Vitest**: Node.js `v22.24.0` LTS and `npm` `10.9.9` at `/usr/local`.
- **Rust / Tauri v2 (Linux)**: Rust `1.101.0` (`rustc`/`cargo`/`rustup` via `/root/.cargo/bin`, symlinked to `/usr/local/bin`) + `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `pkg-config`.
- **GitHub CLI (`gh`)**: `gh` `2.93.0` at `/home/linuxbrew/.linuxbrew/bin/gh` (authenticated as `Sarculo` via `/home/caelo/.config/gh`).
- **Windows / macOS / Android installers**: Built automatically via GitHub Actions `.github/workflows/release.yml` on `v*` tags or manual `workflow_dispatch`.

## 3. Ordered Milestones

### M1 — Core Engine & Formats (**Complete**)
- Scaffold Vite + React + TypeScript + Vitest (minimal config, no heavy UI kit).
- Implement `src/core/` with pure TypeScript modules and full Vitest coverage:
  - `models/` — canonical interfaces (`TextDocument`, `TextAnnotation`, `DictionaryFile`, `DictionaryEntry`, `LocalConflict`, `SyncMeta`, `DictionaryProvider`).
  - `markup/` — `{{surface|id}}` parser, validator, serializer, discontiguous span grouping, `\{{` escaping.
  - `tokenizer/` — script-general word/span segmentation + optional lemmatizer hook (`DEC-018`).
  - `importers/` — `.linguae.md` and `.linguae-dict.yaml`/`.json` parsers & validators with clear error messages.
  - `merge/` — safe-import engine (auto-add missing, never overwrite differing `explanation`, emit local-only `LocalConflict`) + entry-level dictionary sync merge (`updatedAt` + `deletedAt`).
  - `dictionary/normalize.ts` — headword normalization.
- **Exit criterion**: Met — all 29 Vitest tests pass with fixtures covering German separable verbs, French `ne ... pas`, escaped braces, malformed inputs, CRLF handling, and local-only conflict guarantees.

### M2 — Local-First Web App (Reader + Personal Dictionary) (**Complete**)
- IndexedDB (`linguae_v1`) and `MemoryStorage` adapters keeping `local_conflicts` strictly separate from syncable stores.
- All 7 views + `FloatingPopover` + CSS Modules design tokens + sample German story loader.
- **Exit criterion**: Met — UI contract tests in `tests/ui/contracts.test.tsx` verify exact labels (`Explanation`, `Here:`, `Details`, `Edit`, `Import explanation from…`, `Edit text`), pure clean reading default (`OFF`), explicit-only attach, and zero occurrences of `"default"` / `"contextual"` in rendered UI text.

### M3 — WebDAV Sync (**Complete**)
- `SyncBackend` interface, pure-TS XML `<multistatus>` parser, `WebDavSyncBackend`, and `runSync` orchestrator with conflict-copy preservation and entry-level dictionary merge.
- `SettingsView` with WebDAV config, **Test connection**, **Sync now**, and local-only conflict disclaimer.
- **Exit criterion**: Met — `tests/core/sync.test.ts` verifies two-device merge, conflict-copy preservation, schema version guard, and asserts `LocalConflict` records never appear in any outbound HTTP body.

### M4 — Dictionary Supplements (**Complete**)
- `DictionaryProviderRegistry`, `WiktionaryProvider` (REST v1 API), pure-TS `StarDictReader` (`.ifo`, `.idx`/`.idx.gz`, `.dict`/`.dz` via `fflate`), and `StarDictProvider` cached from WebDAV `<webdav-root>/stardict/`.
- Wired into **`Import explanation from…`** via `DictionaryLookupDrawer` in popover quick action, popover Edit mode, and Personal Dictionary Edit mode.
- **Exit criterion**: Met — `tests/core/dictionaryProviders.test.ts` verifies Wiktionary REST v1 parsing/HTML stripping/fallback, synthetic gzip `.dict.dz` StarDict reading, and registry error isolation.

### M5 — Tauri v2 Native Packaging, Private iOS PWA & Standalone Desktop TUI/CLI (**Complete**)
- Shared pure-Rust core (`crates/linguae-core`) and standalone zero-WebView binary (`crates/linguae-tui` → `linguae`).
- Tauri v2 native shell (`src-tauri/` + `src/platform/tauri/`) reusing `linguae-core`.
- Offline `vite-plugin-pwa` Service Worker, manifest, icons, `navigator.storage.persist()`, and [pwa-hosting.md](./pwa-hosting.md).
- GitHub Actions CI (`.github/workflows/ci.yml`) and cross-platform release workflow (`.github/workflows/release.yml`).
- **Exit criterion**: Met — web/PWA build verified, Rust workspace tests/checks pass including `src-tauri`, standalone 9.5 MB `target/release/linguae` binary smoke-tested end-to-end.

## 4. Open Questions (Deferred Until Relevant Milestone)

1. **WebDAV server details (M3 / M5)**: Is the user's existing WebDAV server already over HTTPS, and can it serve static files for the iPhone PWA on the same origin?
2. **YAML parser choice (M1 — Resolved by `DEC-020`)**: Selected the `yaml` npm package (`^2.7.0`).
3. **German / case-sensitive homographs (M1–M2)**: Confirm whether case-insensitive normalized keys (with multiple senses inside `details` if needed) are sufficient, or if any language needs case-preserving keys.
4. **Wiktionary endpoint specifics (M4 — Resolved by `DEC-021`)**: Using Wiktionary REST v1 definitions endpoint (`https://en.wiktionary.org/api/rest_v1/page/definition/{term}`) with lowercase fallback on 404.
5. **StarDict memory budget on iOS Safari (M4–M5)**: Verify maximum practical `.idx`/`.dict.dz` size in JS/WASM on iOS PWA and consider chunked OPFS range reads if large dictionaries are used.
6. **Optional lightweight lemmatizer (Post-M2, `DEC-018`)**: Revisit only if user later wants tiny per-language wordform→lemma tables; do not block any core milestone on it.
