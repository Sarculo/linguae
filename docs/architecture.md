# Architecture — Linguae

## 1. Platform Strategy: Option A (`DEC-016`)

**Linguae** uses a **Shared Web Core** built with TypeScript, React, and Vite, delivered across all four target platforms with zero paid Apple Developer account and zero public web server:

| Target Platform | Packaging / Runtime | Key Platform Details |
| --- | --- | --- |
| **Windows, macOS, Linux, Android** | **Tauri v2** (`src-tauri/`, native Rust shell wrapping the shared web UI) | Direct native HTTP to WebDAV (zero CORS), `LocalFileStorage` via `crates/linguae-core`, native OS app data directory |
| **Windows, macOS, Linux (Non-Web)** | **Standalone Pure-Rust TUI & CLI** (`crates/linguae-tui` → binary `linguae`) | Zero browser, zero WebView, zero Node.js; shares `crates/linguae-core` and exact `LocalFileStorage` / WebDAV schema |
| **iPhone (iOS)** | **Private Home Screen PWA** (`vite-plugin-pwa`, offline Service Worker) | Served privately over HTTPS (e.g., same origin as WebDAV, or Tailscale/WireGuard/LAN HTTPS). Installed via Safari **Share → Add to Home Screen**. Never expires (no 7-day sideloading limit). |

*Note*: If the user ever acquires a Mac + signing workflow later, the same Tauri v2 project can also target iOS natively without changing `src/core/` or `src/ui/`.

## 2. Layered Architecture

```mermaid
flowchart TD
    UI["src/ui/ — React Views (Reader, FloatingPopover, TextEditor, DictionaryView, ConflictsView, ImportModal, SettingsView)"]
    CORE["src/core/ — Pure TypeScript Domain Logic (markup, importers, merge/conflicts, sync state machine, DictionaryProvider registry, tokenizer)"]
    PLAT["src/platform/ — Adapter Interfaces (PlatformStorage, PlatformHttp, StarDictEngine, SecureCredentialStore)"]
    TAURI["src/platform/tauri + src-tauri/ (Rust: FS/SQLite, native HTTP, StarDict engine, keyring)"]
    WEB["src/platform/web (IndexedDB, OPFS, Fetch, JS/WASM StarDict, Service Worker)"]
    WEBDAV["User's WebDAV Server (meta.json, texts/, dictionaries/, stardict/)"]
    WIKT["Wiktionary Online API"]

    UI --> CORE
    CORE --> PLAT
    PLAT --> TAURI
    PLAT --> WEB
    TAURI --> WEBDAV
    WEB --> WEBDAV
    CORE --> WIKT
```

### Strict Layer Boundaries
- **`src/core/`**: 100% pure TypeScript. **Zero** imports from React, DOM/browser globals, IndexedDB, or `@tauri-apps/*`. All I/O goes through injected interfaces (`PlatformStorage`, `PlatformHttp`, `StarDictEngine`, `SyncBackend`). Must be fast and completely unit-testable in **Vitest**.
- **`src/platform/`**: Thin runtime adapters implementing the interfaces consumed by `src/core/`.
  - `tauri` adapter invokes Rust commands in `src-tauri/`.
  - `web` adapter uses IndexedDB (structured data + local conflicts), OPFS/Cache API (cached StarDict files), `fetch` (WebDAV + Wiktionary), and JS/WASM decompression for `.dict.dz`.
- **`src/ui/`**: React components consuming `src/core/` hooks/services. Styled with **CSS Modules + design tokens** (no heavy component framework lock-in; lightweight and easy to theme cleanly for long reading sessions).
- **`src-tauri/`**: Minimal Rust backend providing only platform primitives that benefit from native access (HTTP without CORS, local durable storage, keyring, and fast StarDict indexing/decompression).

## 3. Canonical Data Models

```ts
/** ISO 639-1 (preferred) or BCP-47 language code, lowercased (e.g., "de", "fr", "en"). */
export type LanguageCode = string;

/** Canonical text document synced to <webdav-root>/texts/<id>.json */
export interface TextDocument {
  schemaVersion: 1;
  id: string;                 // UUID v4
  title: string;
  language: LanguageCode;
  tags?: string[];
  source?: string;
  /**
   * Canonical body stored directly in {{surface|id}} markup.
   * Zero character offsets; supports multi-word and discontiguous spans.
   */
  bodyMarkup: string;
  /** Keyed by annotation ID referenced in bodyMarkup. */
  annotations: Record<string, TextAnnotation>;
  createdAt: string;          // ISO 8601 UTC
  updatedAt: string;          // ISO 8601 UTC
  deletedAt?: string | null;  // Tombstone for safe sync
}

export interface TextAnnotation {
  /** Normalized headword linking into dictionaries/<language>.json (optional). */
  lemma?: string;
  /** Occurrence-specific contextual meaning (UI label: "Here:"). */
  here?: string;
  createdAt: string;          // ISO 8601 UTC
  updatedAt: string;          // ISO 8601 UTC
}

/** Canonical dictionary file synced to <webdav-root>/dictionaries/<lang>.json */
export interface DictionaryFile {
  schemaVersion: 1;
  language: LanguageCode;
  /** Keyed by normalized headword (trim + NFC + language-aware case normalization). */
  entries: Record<string, DictionaryEntry>;
  updatedAt: string;          // ISO 8601 UTC
}

export interface DictionaryEntry {
  headword: string;           // Display form (preserves original casing, e.g., German "Gift")
  /** Primary reusable meaning (UI label: "Explanation"). */
  explanation: string;
  /** Optional free-form Markdown/text for IPA, POS, morphology, examples, tags (UI label: "Details"). */
  details?: string;
  createdAt: string;          // ISO 8601 UTC
  updatedAt: string;          // ISO 8601 UTC
  deletedAt?: string | null;  // Tombstone for entry-level sync merge
}

/**
 * STRICTLY LOCAL-ONLY. Stored only in device-local storage.
 * MUST NEVER be serialized into WebDAV files or pushed by SyncBackend.
 */
export interface LocalConflict {
  id: string;                 // UUID v4
  language: LanguageCode;
  normalizedHeadword: string;
  displayHeadword: string;
  existingExplanation: string;
  existingDetails?: string;
  incomingExplanation: string;
  incomingDetails?: string;
  sourceLabel: string;        // e.g., filename or text title
  detectedAt: string;         // ISO 8601 UTC
}

export interface SyncMeta {
  schemaVersion: 1;
  app: 'linguae';
  createdAt: string;
  updatedAt: string;
}

export interface DictionaryLookupResult {
  providerId: string;
  providerName: string;
  headword: string;
  partOfSpeech?: string;
  /** Plain-text/markdown snippet suitable for inserting into Explanation. */
  definition: string;
  /** Optional extra info suitable for Details (IPA, etymology, examples). */
  extra?: string;
}

export interface DictionaryProvider {
  readonly id: string;
  readonly name: string;
  readonly isOffline: boolean;
  supportsLanguage(language: LanguageCode): boolean;
  lookup(term: string, language: LanguageCode): Promise<DictionaryLookupResult[]>;
}
```

### `TextNoteCitation` & `NoteItem` (`DEC-027`)
- `TextDocument.noteCitations?: Record<string, { noteId?: string; createdAt: string; updatedAt: string }>` maps position-based `[^id]` markers inside `bodyMarkup` to standalone `NoteItem` records.
- `NoteItem` (`<webdav-root>/notes/<id>.json`): `{ schemaVersion: 1, id, header, content, createdAt, updatedAt, deletedAt }`, synced using the same ETag + conflict-copy rules as `TextDocument`.
- IndexedDB database `linguae_v1` is bumped to `DB_VERSION = 2` to create the `notes` object store cleanly on upgrade.

### Headword Normalization Rule
- Trim leading/trailing whitespace and collapse internal whitespace to single spaces.
- Apply Unicode **NFC** normalization.
- Preserve display casing in `DictionaryEntry.headword`, and use case-insensitive key lookup (`.toLocaleLowerCase(language)`) **or** language-specific rules carefully documented in `src/core/dictionary/normalize.ts`.
  - *Note on German*: Because nouns are capitalized (`Gift` vs. verbs/adjectives), normalizing keys with lowercase is standard for lookup ergonomics; if a future collision ever matters (e.g., German homographs differing only by case), `details` can hold both senses rather than splitting the key by default.

## 4. Why `bodyMarkup` Uses `{{surface|id}}` Directly (`DEC-012`)

Storing `bodyMarkup` directly in `{{surface|id}}` format instead of `{ start, end }` offsets gives four architectural wins:
1. **LLMs write the canonical format directly** — no fragile character-offset math during AI authoring.
2. **Discontiguous phrases are native** — German separable verbs (`{{fängt|2}} heute {{an|2}}`) or French negation (`{{ne|3}} sais {{pas|3}}`) share the same annotation ID automatically.
3. **Text editing never misaligns notes** — the dedicated **`Edit text`** mode edits `bodyMarkup` directly with instant validation.
4. **Parsing is fast and deterministic** — a single linear pass turns `bodyMarkup` into typed tokens (`plain` | `span` | `escaped`) for rendering the pure-clean reading view.

## 5. WebDAV Layout & Sync Protocol (`DEC-017`)

### Remote Directory Layout
```text
<webdav-root>/
├── meta.json                       # { schemaVersion: 1, app: "linguae", ... }
├── texts/
│   └── <text-id>.json              # One JSON file per TextDocument
├── dictionaries/
│   └── <lang>.json                 # One JSON file per language Personal Dictionary
├── notes/
│   └── <note-id>.json              # One JSON file per NoteItem (Header + Content)
└── stardict/                       # Read-only dictionary source folder (user-managed)
    └── <dict-name>/
        ├── <dict-name>.ifo
        ├── <dict-name>.idx         # (or .idx.gz)
        └── <dict-name>.dict.dz     # (or .dict)
```

### Sync Transport Boundary
All remote sync goes through a `SyncBackend` interface (currently implemented by `WebDavSyncBackend`). A future custom sync server can implement `SyncBackend` without touching `src/core/` merge logic or `src/ui/`.

### Sync Rules
1. **Texts (`texts/<id>.json`)**:
   - Track remote `ETag` (falling back to `Last-Modified` / content hash if a WebDAV server omits ETags) and local dirty flag per text.
   - Pull new/updated remote files; push dirty local files with conditional `If-Match` when supported.
   - On concurrent remote + local edits to the same text: preserve **both** versions by writing the local copy to a new backup conflict-copy text (e.g., `<title> (conflict copy)`) rather than silently losing text.
2. **Dictionaries (`dictionaries/<lang>.json`)**:
   - Merge **per entry** keyed by normalized headword, using per-entry `updatedAt` timestamps and `deletedAt` tombstones (last-write-wins at the entry level for two-device sync).
   - **Important distinction**: WebDAV sync merges *your own edits across devices* (same user, two devices). By contrast, **AI/batch imports** use the safe-import rule (`DEC-014`): auto-add missing entries, never overwrite differing `explanation`, and record a **local-only `LocalConflict`**.
3. **Local-Only Boundary (Never Synced)**:
   - `LocalConflict` records live strictly in device-local storage (`local_conflicts` store).
   - Downloaded StarDict cache files live strictly in device-local cache.
   - Credentials live strictly in `SecureCredentialStore` (OS keyring on Tauri; encrypted/scoped local settings on Web/PWA — never written to WebDAV).
4. **Schema Versioning**:
   - Every JSON document carries `schemaVersion: 1`. When reading a newer unknown `schemaVersion`, refuse to overwrite it and show a clear upgrade prompt.

## 6. Private Home Screen PWA Hosting (iOS)

Browsers require **HTTPS** (or `localhost`) for Service Workers, offline caching, and **Add to Home Screen** PWA installation:

- **Recommended setup**: Host the built static `dist/` folder privately on the **same server/origin** as your WebDAV server (e.g., Caddy/Nginx serving `/linguae-app/` alongside `/webdav/`, reachable only over LAN, Tailscale/WireGuard, or your private HTTPS endpoint).
  - Same-origin eliminates CORS configuration completely.
- **Alternative**: Serve `dist/` on a separate private HTTPS host/port and enable CORS headers (`Access-Control-Allow-Origin`, `OPTIONS`, `PROPFIND`, `GET`, `PUT`, `DELETE`, `If-Match`, `Authorization`) on the WebDAV server.
- **iOS storage durability**: Safari persists IndexedDB for Home Screen PWAs much more reliably than regular browser tabs; the app should still request `navigator.storage.persist()` on startup when available.

## 7. Planned Repository Directory Tree

```text
linguae/
├── AGENTS.md
├── README.md
├── docs/
│   ├── vision.md
│   ├── product-spec.md
│   ├── architecture.md
│   ├── formats.md
│   ├── decisions.md
│   └── status-and-roadmap.md
├── package.json
├── tsconfig.json
├── vite.config.ts
├── index.html
├── src/
│   ├── main.tsx
│   ├── core/
│   │   ├── models/             # Canonical TypeScript types
│   │   ├── markup/             # {{surface|id}} parser, validator, serializer
│   │   ├── tokenizer/          # Script-general word/span segmentation (+ optional lemmatizer hook)
│   │   ├── importers/          # .linguae.md and .linguae-dict.yaml/.json parsers & validators
│   │   ├── merge/              # Safe-import engine + LocalConflict creation + entry-level sync merge
│   │   ├── sync/               # SyncBackend interface + WebDavSyncBackend + sync scheduler
│   │   └── dictionary/         # DictionaryProvider interface, registry, normalizer, Wiktionary provider
│   ├── platform/
│   │   ├── types.ts            # PlatformStorage, PlatformHttp, StarDictEngine, SecureCredentialStore
│   │   ├── web/                # IndexedDB, OPFS, Fetch, JS/WASM StarDict adapter
│   │   └── tauri/              # Tauri invoke() adapter
│   └── ui/
│       ├── styles/             # Design tokens & base typography CSS
│       ├── components/         # FloatingPopover, HighlightToggle, ConflictCard, etc.
│       └── views/              # LibraryView, ReaderView, TextEditorView, DictionaryView, ConflictsView, ImportView, SettingsView
├── Cargo.toml                  # Rust workspace: linguae-core, linguae-tui, src-tauri
├── .github/workflows/          # CI (ci.yml) & cross-platform Release (release.yml)
├── public/                     # PWA SVG/PNG icons & apple-touch-icon.png
├── crates/
│   ├── linguae-core/           # Shared pure-Rust engine (models, markup, importers, merge, storage, WebDAV, Wiktionary, StarDict)
│   └── linguae-tui/            # Standalone zero-WebView desktop TUI (ratatui) & CLI (clap) binary `linguae`
├── src-tauri/                  # Tauri v2 shell (Win, macOS, Linux, Android) reusing linguae-core
└── tests/
    └── core/                   # Vitest unit & fixture tests (mirrors src/core/)
```

## 8. Testing Strategy

- **Unit & property tests (Vitest, `src/core/`)**:
  - `markup`: single words, multi-word phrases, discontiguous spans, escaped `{{`, punctuation boundaries, malformed tags, orphaned IDs.
  - `importers`: valid & invalid `.linguae.md` and `.linguae-dict.yaml`/`.json` fixtures.
  - `merge`: missing auto-add, identical no-op, differing `explanation` creates `LocalConflict` without modifying existing entry, `deletedAt` tombstones, entry-level sync merge.
  - `sync`: mocked `SyncBackend` testing ETag updates, conflict-copy preservation on concurrent text edits, and asserting `LocalConflict` is **never** included in any outbound payload.
  - `dictionary`: normalization edge cases and mocked Wiktionary response parsing.
- **UI contract tests (later milestones)**:
  - Verify exact required labels (`Explanation`, `Here:`, `Details`, `Edit`, `Import explanation from…`, `Edit text`).
  - Verify `"default"` and `"contextual"` never render in UI text.
  - Verify reading mode defaults to highlight `OFF` and popover defaults to read-only.
- **Manual cross-platform checks (Milestone 5)**:
  - Tauri v2 smoke tests on Windows/macOS/Android and Safari Home Screen PWA offline test on iPhone.
