# AGENTS.md — Mandatory Onboarding Guide for Linguae

This file is the **entry point for every AI agent and human contributor** working on **Linguae**. Assume zero prior conversation context: everything required to understand what **Linguae** is, what it deliberately refuses to be, and how it must be built lives in this repository's documentation.

## 1. Required Reading Order

Read these documents **in order** before proposing architecture changes, modifying data formats, or writing feature code:

1. [docs/vision.md](./docs/vision.md) — Mission, core workflows, language focus, and explicit non-goals.
2. [docs/product-spec.md](./docs/product-spec.md) — Exact UI terminology, user flows, popover behavior, editing modes, and dictionary UX.
3. [docs/architecture.md](./docs/architecture.md) — Option A platform strategy, module boundaries, TypeScript schemas, WebDAV sync, and testing.
4. [docs/formats.md](./docs/formats.md) — Authoritative AI import formats (`.linguae.md`, `.linguae-dict.yaml`/`.json`) and canonical WebDAV JSON schemas.
5. [docs/decisions.md](./docs/decisions.md) — Full decision log (`DEC-001`–`DEC-026`): approved, rejected, and deferred choices. **Read rejected decisions so you never re-introduce them.**
6. [docs/status-and-roadmap.md](./docs/status-and-roadmap.md) — Current implementation status, milestone order, prerequisites, and open questions.

## 2. Ten Non-Negotiable Invariants (Hard Rules)

Never violate any of the following rules without an explicit decision from the user and a corresponding update to [docs/decisions.md](./docs/decisions.md):

1. **UI Terminology (`Explanation`, `Here:`, `Details`)**: Never display the internal terms `"default"` or `"contextual"` anywhere in the user interface. Always label the Personal Dictionary meaning **`Explanation`** and the per-occurrence contextual meaning **`Here:`**. Everything else belonging to a dictionary entry lives under **`Details`**.
2. **Explicit Attachment Only**: Never automatically attach Personal Dictionary entries to words in a text. Annotations exist only where explicitly created by the user or explicitly imported in an annotated text. Clicking an unannotated word may *look up* candidates in the Personal Dictionary and offer to attach them, but must never attach them silently.
3. **Pure Clean Reading by Default**: In reading mode, annotated words MUST have zero visual markers (no underlines, highlights, badges, or background tints) by default. Highlighting annotated spans is strictly an optional toggle that **defaults to `OFF`**.
4. **Read-Only Popover by Default**: Clicking a word or span opens a floating popover in **read-only mode** showing the word/headword, **`Explanation`**, **`Here:`**, a **`Details`** trigger/section, an explicit **`Edit`** button, and a quick **`Import explanation from…`** action. Never open directly into editable text inputs.
5. **Progressive Disclosure of `Details`**: Quick-click lookup in the reading popover displays only the word/headword, **`Explanation`**, **`Here:`**, and a **`Details`** trigger. Extra fields (IPA, part of speech, morphology, example sentences, tags, notes) belong inside **`Details`** and are shown directly in the Personal Dictionary view or when **`Details`** is expanded/opened.
6. **Safe Import & Local-Only Conflicts**: Importing AI-authored texts or Personal Dictionary batches MUST automatically add *missing* dictionary entries and MUST NEVER silently overwrite an existing entry whose `explanation` differs. Conflicting entries MUST be stored as **local-only conflicts** (`LocalConflict`) and **MUST NEVER be synced to WebDAV**.
7. **Stay Manual & Focused**: Do not add flashcards, spaced repetition (SRS), built-in AI chat/tutors, in-app LLM auto-annotation, or dictionary-first auto-popping reading overlays. External/offline dictionaries are strictly lightweight supplements behind `DictionaryProvider`.
8. **No Character Offsets in AI Formats**: AI-authored annotated texts MUST use the `{{surface|id}}` inline span syntax with a `---annotations---` YAML block (as specified in [docs/formats.md](./docs/formats.md)). Never require LLMs or users to compute character start/end offsets.
9. **No Apple Developer Account & No Public Web Server**: iOS MUST remain supported as a **Private Home Screen PWA** served privately (for example, alongside the user's own WebDAV server over HTTPS). Do not introduce dependencies on a paid Apple Developer account, App Store distribution, or a public SaaS backend.
10. **Language-Scoped Personal Dictionaries**: Personal Dictionary entries MUST be strictly partitioned by language code (e.g., `de`, `fr`, `es`, `en`). A word in one language must never collide with or leak into another language's dictionary.

## 3. Core Architecture Guardrails

- Keep `src/core/` **100% pure TypeScript** with zero dependencies on React, DOM APIs, IndexedDB, `fetch` globals where avoidable (inject HTTP/storage adapters), or Tauri APIs. Core logic must run directly in Vitest.
- Keep `src/platform/` as the sole boundary between `src/core/` and runtime APIs (`PlatformStorage`, `PlatformHttp`, `StarDictEngine`, `SecureCredentialStore`).
- Keep WebDAV behind the `SyncBackend` interface so a custom sync server can replace or sit beside WebDAV in the future without rewriting domain logic.
- Store `TextDocument.bodyMarkup` directly in the canonical `{{surface|id}}` format. Occasional text edits happen in a dedicated **`Edit Text`** mode — never build a fragile live WYSIWYG offset-tracking editor in reading mode.

## 4. Documentation Maintenance Protocol

Whenever you make a meaningful change to code, schemas, UX, dependencies, or tooling:

1. **Update [docs/status-and-roadmap.md](./docs/status-and-roadmap.md)** — record what changed, what is complete, what is blocked, and any newly surfaced open questions.
2. **Update [docs/decisions.md](./docs/decisions.md)** — record every new architectural or product decision (approved, rejected, or superseded). **Never delete rejected decisions.** If a past decision changes, mark the old entry `Superseded by DEC-XXX` and add a new entry referencing it.
3. **Sync specs with code** — keep [docs/product-spec.md](./docs/product-spec.md), [docs/architecture.md](./docs/architecture.md), and [docs/formats.md](./docs/formats.md) accurately aligned with the actual codebase. If documentation and code disagree, stop and resolve the discrepancy explicitly before continuing.
4. **Preserve UI copy contracts** — verify exact formal Title Case strings (`Explanation`, `Here:`, `Details`, `Edit`, `Import Explanation From…`, `Edit Text`) whenever touching UI components or tests.
5. **Respect the current milestone** — do not jump ahead into later milestones (e.g., adding Tauri Rust bindings or StarDict parsers) before completing the active milestone unless the user explicitly asks.

## 5. Quick Decision Index

Before proposing an idea, check [docs/decisions.md](./docs/decisions.md). In particular, these common ideas are **already rejected or deferred**:

- Flashcards / SRS (`DEC-002` — Rejected)
- Built-in AI chat / in-app auto-annotation (`DEC-003` — Rejected)
- Dictionary-first auto-lookup reader (`DEC-004` — Rejected)
- Auto-attaching existing dictionary words (`DEC-005` — Rejected)
- Exposing `"default"` / `"contextual"` labels in UI (`DEC-008` — Rejected)
- Always-on underlines/highlights in reading view (`DEC-009` — Rejected)
- Live WYSIWYG editing during reading (`DEC-011` — Rejected)
- Character-offset anchoring in AI/import formats (`DEC-012` — Rejected)
- Syncing unresolved import conflicts to WebDAV (`DEC-014` — Rejected)
- Flutter / Pure PWA-only / paid Apple Developer / public server (`DEC-016` — Rejected)
- Heavy mandatory offline lemmatization (`DEC-018` — Deferred/Optional)
