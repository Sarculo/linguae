# Status & Roadmap — `linguae`

**Last Updated:** 2026-12-30
**Current Phase:** M1 Complete — Ready for M2 (Local-First Web App)

## 1. Current Status

### Completed
- Product discovery and architecture alignment with the user.
- Project directory initialized at `/root/.gemini/antigravity/scratch/linguae` with Git on branch `main`.
- Complete documentation suite authored for long-term agent consistency:
  - [AGENTS.md](../AGENTS.md)
  - [README.md](../README.md)
  - [vision.md](./vision.md)
  - [product-spec.md](./product-spec.md)
  - [architecture.md](./architecture.md)
  - [formats.md](./formats.md)
  - [decisions.md](./decisions.md) (`DEC-001`–`DEC-020`)
  - [status-and-roadmap.md](./status-and-roadmap.md)
- **M1 — Core Engine & Formats** implemented and verified:
  - Vite + React + TypeScript + Vitest scaffold (`package.json`, `tsconfig.json`, `vite.config.ts`, minimal placeholder app shell).
  - Pure TypeScript domain engine under `src/core/` (`models/`, `dictionary/`, `markup/`, `tokenizer/`, `importers/`, `merge/`).
  - Verified with `npm run typecheck`, `npm test` (5 test files, 29 tests passing), `npm run build`, and purity check confirming zero React/Tauri imports inside `src/core/`.

### Not Started
- M2 UI views & IndexedDB adapter (`LibraryView`, `ReaderView`, `FloatingPopover`, `TextEditorView`, `DictionaryView`, `ConflictsView`, `ImportView`).
- M3 WebDAV sync, M4 dictionary supplements, M5 Tauri v2 backend & private iOS PWA packaging.

## 2. Environment Prerequisites (Before Starting M1 / M5)

As of 2026-12-30:
- **M1–M4 (Web Core & Vitest)**: **Ready** — Node.js `v22.24.0` LTS and `npm` `10.9.9` are installed at `/usr/local`.
- **GitHub CLI (`gh`)**: `gh` `2.93.0` is available at `/home/linuxbrew/.linuxbrew/bin/gh` (authenticated as `Sarculo` via `/home/caelo/.config/gh`).
- **Required for M5 (Tauri v2 Native Builds)**: `rustc`, `cargo`, platform system dependencies, and Android SDK/NDK for Android builds (not yet installed).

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

### M2 — Local-First Web App (Reader + Personal Dictionary)
- Implement `src/platform/web/` IndexedDB adapter (keeping `local_conflicts` strictly separate from syncable stores).
- Implement CSS Modules + design tokens tuned for clean, distraction-free reading.
- Build views:
  - `LibraryView` (list, filter by language, search, create/delete/open).
  - `ReaderView` (pure clean reading default, optional highlight toggle defaulted `OFF`, **`Edit text`** entrance).
  - `FloatingPopover` (read-only default, **`Explanation`**, **`Here:`**, **`Details`** disclosure, explicit **`Edit`** button, unannotated lookup + manual headword picker + explicit attach).
  - `TextEditorView` (direct `bodyMarkup` editor with live validation).
  - `DictionaryView` (language-scoped list/search, **`Explanation`** + **`Details`** shown directly, add/edit/delete).
  - `ConflictsView` (local-only conflicts: Keep current / Use incoming / Merge manually).
  - `ImportView` (import `.linguae.md` and `.linguae-dict.yaml`/`.json` with structured summary report).
- **Exit criterion**: Full end-to-end manual and AI-import workflow works offline in the browser, with UI contract tests verifying exact labels (`Explanation`, `Here:`, `Details`, `Edit`, `Import explanation from…`, `Edit text`) and confirming `"default"` / `"contextual"` never appear in UI text.

### M3 — WebDAV Sync
- Define `SyncBackend` interface and implement `WebDavSyncBackend`.
- Implement per-text ETag/hash sync with backup conflict-copy preservation on concurrent edits.
- Implement entry-level merge for `dictionaries/<lang>.json` with tombstones.
- Build `SettingsView` (WebDAV URL/root/credentials, manual **Sync now**, status/errors, local-only conflict disclaimer).
- Add tests asserting `LocalConflict` records are **never** serialized or pushed to WebDAV.
- **Exit criterion**: Two simulated/real clients stay in sync via WebDAV without data loss or leaking local-only conflicts.

### M4 — Dictionary Supplements
- Implement `DictionaryProvider` registry in `src/core/dictionary/`.
- Implement **Wiktionary Online API** provider.
- Implement **StarDict** provider reading `.ifo`/`.idx`/`.dict.dz` from `<webdav-root>/stardict/` and caching locally (with storage management in `SettingsView`).
- Wire **`Import explanation from…`** in popover edit mode, popover quick action, and Personal Dictionary edit mode.
- **Exit criterion**: User can look up terms via Wiktionary (online) or cached StarDict (offline) and insert selected definitions into **`Explanation`** / **`Details`**.

### M5 — Tauri v2 Native Packaging & Private iOS PWA
- Add `src-tauri/` Rust backend implementing `PlatformStorage`, `PlatformHttp` (zero-CORS WebDAV), `SecureCredentialStore`, and native StarDict indexing/decompression.
- Package and smoke-test **Windows**, **macOS**, and **Android** builds via Tauri v2.
- Configure `vite-plugin-pwa` offline Service Worker + `manifest.webmanifest` + `navigator.storage.persist()` for **iPhone Private Home Screen PWA**.
- Add a concise self-hosting guide (`docs/pwa-hosting.md`) showing private HTTPS setup alongside WebDAV (same-origin reverse proxy or Tailscale HTTPS + CORS).
- **Exit criterion**: Runs locally on Win/macOS/Android (Tauri v2) and offline on iPhone (Private Home Screen PWA), syncing smoothly through WebDAV.

## 4. Open Questions (Deferred Until Relevant Milestone)

1. **WebDAV server details (M3 / M5)**: Is the user's existing WebDAV server already over HTTPS, and can it serve static files for the iPhone PWA on the same origin?
2. **YAML parser choice (M1 — Resolved by `DEC-020`)**: Selected the `yaml` npm package (`^2.7.0`).
3. **German / case-sensitive homographs (M1–M2)**: Confirm whether case-insensitive normalized keys (with multiple senses inside `details` if needed) are sufficient, or if any language needs case-preserving keys.
4. **Wiktionary endpoint specifics (M4)**: Choose between Wiktionary REST v1 definitions endpoint vs. Action API wikitext parsing for best multi-language Indo-European coverage.
5. **StarDict memory budget on iOS Safari (M4–M5)**: Verify maximum practical `.idx`/`.dict.dz` size in JS/WASM on iOS PWA and consider chunked OPFS range reads if large dictionaries are used.
6. **Optional lightweight lemmatizer (Post-M2, `DEC-018`)**: Revisit only if user later wants tiny per-language wordform→lemma tables; do not block any core milestone on it.
