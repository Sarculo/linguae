# Vision — `linguae`

## 1. Mission

**linguae** is a personal language-learning notebook built to make **making and reading language notes as easy, fast, and low-friction as possible**.

The primary pain point it eliminates is the interruption of looking up and recording words while reading a text. Instead of bouncing between a reader, a notes app, and a flashcard tool, a learner keeps two tightly coupled, minimal tools in one local-first app:

1. **Annotated Texts** — texts where clicking any word or phrase immediately reveals the learner's own notes (and optional supplemental dictionary lookup), without visual clutter.
2. **Personal Dictionary** — a language-scoped collection of words, idioms, and expressions serving as durable storage (not a flashcard engine).

## 2. Core Principles

- **Effortless click-to-lookup while reading**: Reading feels like reading a clean page. Help is one click away in a lightweight floating popover.
- **Two-layer notes, minimal chrome**: Each annotated occurrence can connect a reusable **dictionary meaning** (shown as **`Explanation`**) with a **sentence-specific note** (shown as **`Here:`**), such as inflection, tense, register, or idiomatic nuance. Extra metadata stays tucked inside **`Details`**.
- **Explicit, manual control**: The app never assumes every word needs an annotation and never auto-attaches dictionary words across a text. Only the words that matter to the learner are annotated.
- **Fast and focused**: No flashcard queues, no streak counters, no heavy reader chrome, and no built-in AI assistant cluttering the interface.
- **Built for both human notes and external AI authoring**: Learners can paste texts and annotate manually *or* ask an external AI agent to generate complete annotated texts (`.linguae.md`) and Personal Dictionary word lists (`.linguae-dict.yaml`/`.json`) and import them cleanly.
- **Local-first and user-owned**: Every device keeps a full local copy of the learner's texts and dictionaries, synced via the learner's own WebDAV server. No public cloud service or subscription is required.

## 3. Target User & Workflows

### Workflow A — Manual Reading & Annotation
1. Copy or create a text in a target language.
2. Read the pure, clean text.
3. Click any word (or select a multi-word phrase) that needs a note.
4. Check if the Personal Dictionary already has a matching entry; optionally pull a definition via **`Import explanation from…`** (Wiktionary or a local/WebDAV StarDict dictionary).
5. Explicitly attach and edit the **`Explanation`** (saved to the Personal Dictionary) and/or **`Here:`** note (saved to this occurrence).

### Workflow B — AI-Authored Study Material
1. Ask an external AI agent (using the prompt template and format in [formats.md](./formats.md)) to write an annotated text (`.linguae.md`) or a Personal Dictionary batch (`.linguae-dict.yaml`/`.json`).
2. Import the file into **linguae**.
3. Missing dictionary entries are added automatically. Any entry whose incoming `explanation` conflicts with an existing local entry is **not** overwritten; it is surfaced as a **local-only conflict** for the learner to review on that device.
4. Read and study the imported text immediately with effortless click-to-lookup.

### Workflow C — Curating the Personal Dictionary
1. Open the Personal Dictionary for a specific language (e.g., German, French, Spanish, English).
2. Browse, search, add, or edit entries with full **`Explanation`** + **`Details`** visible.
3. Resolve any local-only import conflicts at leisure.

## 4. Target Languages

- **Current focus**: Indo-European languages (e.g., English, German, French, Spanish, Latin, Italian, Russian, etc.), where inflected forms (*went* → *go*, *ging* → *gehen*), multi-word idioms (*auf die Nerven gehen*), and discontiguous/separable verbs (*fängt … an*, *ne … pas*) are common.
- **Design boundary**: Storage, markup, and tokenization remain **script-general** (Unicode-aware word segmentation and arbitrary span IDs) so non-Indo-European languages can be used later without redesigning the core data model.

## 5. Explicit Non-Goals

To protect long-term simplicity and speed, **linguae** deliberately does **not** aim to become:

- **A flashcard or spaced-repetition (SRS) app** (like Anki). The Personal Dictionary is storage and reference only (`DEC-002`).
- **A built-in AI tutor or chat app**. AI authoring happens externally via clean import formats (`DEC-003`).
- **A dictionary-first reading app** (like LingQ or Yomitan) that auto-highlights every known/unknown word and turns reading into constant dictionary lookup (`DEC-004`). Dictionaries are small supplements.
- **A live WYSIWYG collaborative editor**. Annotated texts are mostly read; occasional edits go through a dedicated **`Edit text`** mode (`DEC-011`).
- **A public cloud SaaS product**. Sync runs on the user's own WebDAV server (with an abstraction allowing a future private server) (`DEC-017`).
- **An App Store / paid-Apple-Developer-dependent iOS app**. iPhone support works via a Private Home Screen PWA served over private HTTPS (`DEC-016`).
