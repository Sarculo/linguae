# linguae

**linguae** is a manual, fast, local-first language-learning notebook built around one core goal: making it as effortless as possible to look up and annotate words while reading.

It combines two focused tools:
1. **Annotated Texts** — clean reading views where clicking a word or phrase opens a floating popover showing its **`Explanation`** (from your personal dictionary), **`Here:`** (its contextual meaning in this sentence), and optional **`Details`**.
2. **Personal Dictionary** — a language-scoped collection of words and expressions (storage without flashcard/SRS bloat) that you can edit manually, supplement from dictionaries (Wiktionary / StarDict), or import in batches from AI agents.

## Key Characteristics

- **Manual, fast, and clean**: Pure clean reading view by default (highlighting annotated spans is an optional toggle, off by default). No flashcards, no SRS, no built-in AI chat.
- **First-class AI authoring**: External AI agents can author complete annotated texts (`.linguae.md`) and Personal Dictionary batches (`.linguae-dict.yaml` / `.json`) using human-readable, offset-free markup.
- **Safe imports**: Missing dictionary entries are added automatically; conflicting explanations are never silently overwritten and appear as local-only conflicts (never synced to WebDAV).
- **Local-first with WebDAV sync**: Data lives locally on every device and syncs via your own WebDAV server.
- **Cross-platform (Option A)**: Shared web core (TypeScript + React + Vite) packaged with **Tauri v2** on Windows, macOS, and Android, and served as a **Private Home Screen PWA** on iPhone (no paid Apple Developer account and no public web server required).

## Documentation

Before making any design or code change, read [AGENTS.md](./AGENTS.md) and the docs below in order:

| Document | Purpose |
| --- | --- |
| [AGENTS.md](./AGENTS.md) | Mandatory onboarding index, non-negotiable invariants, and doc maintenance rules |
| [docs/vision.md](./docs/vision.md) | Mission, core workflows, target languages, and explicit non-goals |
| [docs/product-spec.md](./docs/product-spec.md) | UI terminology, user flows, reading/editing ergonomics, dictionary & sync behavior |
| [docs/architecture.md](./docs/architecture.md) | Platform strategy, layered architecture, data models, WebDAV sync protocol, testing |
| [docs/formats.md](./docs/formats.md) | AI import formats (`.linguae.md`, `.linguae-dict.yaml`), canonical JSON schemas, prompt template |
| [docs/decisions.md](./docs/decisions.md) | Complete decision log (`DEC-001`–`DEC-021`) including approved, rejected, and deferred choices |
| [docs/status-and-roadmap.md](./docs/status-and-roadmap.md) | Current state, ordered milestones, prerequisites, and open questions |

## Project Status

**`v0.4.0` — Pre-M5 Testable Web Release complete** (**M1**, **M2**, **M3**, and **M4** done; 43/43 tests passing). Run `npm run dev` to test locally before **M5** (Tauri v2 native packaging & Private iOS PWA). See [docs/status-and-roadmap.md](./docs/status-and-roadmap.md).
