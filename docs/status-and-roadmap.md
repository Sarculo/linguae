# Status & Roadmap — `linguae`

**Last Updated:** 2026-12-30
**Current Phase:** Pre-M5 Testable Web Release (`v0.4.0`) — **M1, M2, M3, M4 Complete** (paused for user review before M5)

## 1. Current Status

### Completed
- Product discovery and architecture alignment with the user.
- Project directory initialized at `/root/.gemini/antigravity/scratch/linguae` with Git on branch `main`, pushed to `https://github.com/Sarculo/linguae` (`PRIVATE`).
- Complete documentation suite maintained in sync with code:
  - [AGENTS.md](../AGENTS.md)
  - [README.md](../README.md)
  - [vision.md](./vision.md)
  - [product-spec.md](./product-spec.md)
  - [architecture.md](./architecture.md)
  - [formats.md](./formats.md)
  - [decisions.md](./decisions.md) (`DEC-001`–`DEC-021`)
  - [status-and-roadmap.md](./status-and-roadmap.md)
- **M1 — Core Engine & Formats** (`src/core/`): models, normalizer, `{{surface|id}}` parser/serializer/validator/editor, script-general tokenizer, `.linguae.md` & `.linguae-dict.yaml`/`.json` importers, safe-import + local-only conflict engine, entry-level sync merge.
- **M2 — Local-First Web App** (`src/platform/`, `src/ui/`): IndexedDB (`linguae_v1`) & `MemoryStorage` adapters, CSS Modules paper theme, `LibraryView`, `ReaderView` (pure clean default, highlight toggle `OFF`, `Edit text` entrance), `FloatingPopover` (read-only default, `Explanation`, `Here:`, collapsible `Details`, `Edit`, `Import explanation from…`, unannotated explicit-only `Attach`), `TextEditorView`, `DictionaryView`, `ConflictsView`, `ImportView`, sample German fixture loader.
- **M3 — WebDAV Sync** (`src/core/sync/`, `SettingsView`): `SyncBackend` interface, pure-TS namespace-agnostic WebDAV XML `<multistatus>` parser, `WebDavSyncBackend` over `PlatformHttp`, `runSync` (per-text ETag + conflict-copy preservation, entry-level dictionary merge with tombstones, strict exclusion of `LocalConflict` records & credentials).
- **M4 — Dictionary Supplements** (`src/core/dictionary/`, `DictionaryLookupDrawer`): `DictionaryProviderRegistry`, `WiktionaryProvider` (REST v1 API), pure-TS `StarDictReader` (`.ifo`, `.idx`/`.idx.gz`, `.dict`/`.dict.dz` via `fflate`) & `StarDictProvider` cached from WebDAV `<webdav-root>/stardict/`, wired into **`Import explanation from…`**.
- **Verified:** `npm run typecheck` (0 errors), `npm test` (**9 test files, 43 tests passing**, including UI contract tests), `npm run build` (clean bundle), and pure-core check (zero React/DOM/Tauri imports inside `src/core/`).

### Next (Paused for User Verification)
- **M5 — Tauri v2 Native Packaging & Private iOS PWA** (`src-tauri/` Rust backend for Win/macOS/Android, `vite-plugin-pwa` offline Service Worker + `docs/pwa-hosting.md` for iPhone).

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
4. **Wiktionary endpoint specifics (M4 — Resolved by `DEC-021`)**: Using Wiktionary REST v1 definitions endpoint (`https://en.wiktionary.org/api/rest_v1/page/definition/{term}`) with lowercase fallback on 404.
5. **StarDict memory budget on iOS Safari (M4–M5)**: Verify maximum practical `.idx`/`.dict.dz` size in JS/WASM on iOS PWA and consider chunked OPFS range reads if large dictionaries are used.
6. **Optional lightweight lemmatizer (Post-M2, `DEC-018`)**: Revisit only if user later wants tiny per-language wordform→lemma tables; do not block any core milestone on it.
