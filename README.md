# Linguae

**Linguae** is a manual, fast, local-first language-learning notebook built around one core goal: making it as effortless as possible to look up and annotate words while reading.

It combines two focused tools:
1. **Annotated Texts** — clean reading views where clicking a word or phrase opens a floating popover showing its **`Explanation`** (from your personal dictionary), **`Here:`** (its contextual meaning in this sentence), and optional **`Details`**.
2. **Personal Dictionary** — a language-scoped collection of words and expressions (storage without flashcard/SRS bloat) that you can edit manually, supplement from dictionaries (Wiktionary / StarDict), or import in batches from AI agents.

## Key Characteristics

- **Manual, fast, and clean**: Pure clean reading view by default (highlighting annotated spans is an optional toggle, off by default). No flashcards, no SRS, no built-in AI chat.
- **First-class AI authoring**: External AI agents can author complete annotated texts (`.linguae.md`) and Personal Dictionary batches (`.linguae-dict.yaml` / `.json`) using human-readable, offset-free markup.
- **Safe imports**: Missing dictionary entries are added automatically; conflicting explanations are never silently overwritten and appear as local-only conflicts (never synced to WebDAV).
- **Local-first with WebDAV sync**: Data lives locally on every device and syncs via your own WebDAV server.
- **Cross-platform (`v1.1.1`)**:
  - **Desktop (non-web, zero WebView)**: Standalone pure-Rust binary `linguae` (`crates/linguae-tui`) with interactive `ratatui` TUI + scriptable `clap` CLI.
  - **Desktop & Android GUI**: Shared web core wrapped in **Tauri v2** (`src-tauri/`) reusing `crates/linguae-core`.
  - **iPhone (iOS)**: **Private Home Screen PWA** (`vite-plugin-pwa`, offline Service Worker — no paid Apple Developer account and no public web server required). See [docs/pwa-hosting.md](./docs/pwa-hosting.md).

## Documentation

Before making any design or code change, read [AGENTS.md](./AGENTS.md) and the docs below in order:

| Document | Purpose |
| --- | --- |
| [AGENTS.md](./AGENTS.md) | Mandatory onboarding index, non-negotiable invariants, and doc maintenance rules |
| [docs/vision.md](./docs/vision.md) | Mission, core workflows, target languages, and explicit non-goals |
| [docs/product-spec.md](./docs/product-spec.md) | UI terminology, user flows, reading/editing ergonomics, dictionary & sync behavior |
| [docs/architecture.md](./docs/architecture.md) | Platform strategy, layered architecture, data models, WebDAV sync protocol, testing |
| [docs/formats.md](./docs/formats.md) | AI import formats (`.linguae.md`, `.linguae-dict.yaml`), canonical JSON schemas, prompt template |
| [docs/ai-authoring-instructions.md](./docs/ai-authoring-instructions.md) | Standalone copy-pasteable instructions you can hand to any AI to write notes for **Linguae** |
| [docs/pwa-hosting.md](./docs/pwa-hosting.md) | Private HTTPS self-hosting guide for iPhone Home Screen PWA |
| [docs/decisions.md](./docs/decisions.md) | Complete decision log (`DEC-001`–`DEC-029`) including approved, rejected, and deferred choices |
| [docs/status-and-roadmap.md](./docs/status-and-roadmap.md) | Current state, ordered milestones, prerequisites, and open questions |

## Project Status

**`v1.1.1` complete** — **M1–M5 + standalone pure-Rust desktop TUI/CLI**, multi-file import, draggable popover, SHA-256 self-updater, **`Linguae`** display branding, Tauri Service Worker eviction fix, Windows MSI/NSIS uninstaller fixes, synced **`Notes`** with position-based `[^id]` footnote citations (`*`), refined word popover UX (`2a`–`2f`), floating phrase-annotation shortcut (`DEC-028`), and AI-authored Notes import (`DEC-029`). GitHub Actions workflows build Windows, macOS, Linux, Android (`.apk`), standalone `linguae` binaries, and the iOS PWA bundle automatically. See [docs/status-and-roadmap.md](./docs/status-and-roadmap.md).

## Quick Start

- **Web / PWA dev server**: `npm run dev` (build with `npm run build`)
- **Standalone desktop TUI (no browser/WebView)**: `cargo run --release -p linguae-tui`
- **Standalone desktop CLI**: `cargo run --release -p linguae-tui -- texts load-sample`
- **Tauri v2 desktop dev**: `npx tauri dev`
