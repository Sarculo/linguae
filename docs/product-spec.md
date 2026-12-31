# Product Specification — Linguae

This document defines the exact user-facing behavior, terminology, and workflows for **Linguae**. Every UI component and test must follow the labels and invariants specified here.

## 1. Terminology Mapping (Strict UI Contract)

Internal data models distinguish between dictionary-level meaning and occurrence-level meaning. **Never expose `"default"` or `"contextual"` in the UI.**

| Internal Concept | Required UI Label | Where Shown |
| --- | --- | --- |
| Dictionary entry meaning (`DictionaryEntry.explanation`) | **`Explanation`** | Floating popover & Personal Dictionary |
| Occurrence-level note (`TextAnnotation.here`) | **`Here:`** | Floating popover only |
| Extended dictionary metadata (`DictionaryEntry.details`) | **`Details`** | Collapsed/linked in popover; shown directly in Personal Dictionary |
| Enter popover editing | **`Edit`** | Floating popover (read-only by default) |
| Supplement definition lookup | **`Import Explanation From…`** | Popover edit mode (and quick action) & Personal Dictionary edit mode |
| Enter body text editing | **`Edit Text`** | Reader toolbar/menu |
| Toggle annotation highlights | *(Highlight toggle — off by default)* | Reader toolbar/menu |

## 2. Information Architecture

**Linguae** has five top-level areas:

1. **Texts (Library & Reader)** — Browse, search, filter by language, import, create, read, and annotate texts.
2. **Personal Dictionary** — Language-scoped dictionary viewer/editor showing **`Explanation`** and **`Details`**, plus batch import and a **Conflicts** section (when local-only conflicts exist).
3. **Notes** — Language-independent general notes (synced and cached locally) with only **`Header`** and **`Content`**, citable anywhere inside texts via position-based superscript **`*`** markers.
4. **Import** — Accessible from both Texts and Personal Dictionary to import `.linguae.md` annotated texts or `.linguae-dict.yaml` / `.json` dictionary batches.
5. **Settings** — WebDAV connection & sync controls, language list, reading preferences (including default highlight toggle state), and dictionary providers (Wiktionary toggle + StarDict WebDAV folder & local cache).

## 3. Pillar 1: Annotated Texts

### 3.1 Library View
- Lists all local texts with title, language badge, optional tags/source, and last-updated date.
- Filter by language code and search by title/tags.
- Actions: **New text**, **Import text** (`.linguae.md`), open text in Reader, delete text.

### 3.2 Reader View
- **Pure clean reading by default (`DEC-009`)**:
  - Annotated words and phrases render identically to surrounding plain text — no underlines, dots, background highlights, or icons.
  - An **optional highlight toggle** in the reader chrome (default: **`OFF`**) subtly highlights annotated spans when turned on.
- **Clicking / tapping text**:
  - Clicking an **annotated word or span** (including any part of a multi-word or discontiguous span, e.g., either `fängt` or `an` for `{{fängt|2}} ... {{an|2}}`) opens the **Floating Popover** anchored near the clicked word.
  - Selecting a **multi-word phrase** displays an independent fixed floating hint (`Press <Shortcut> to annotate`, default **`Enter`**, configurable under **Settings → Reading Preferences**) without shifting article layout. Pressing the shortcut opens the **Floating Popover** for the selected phrase (`DEC-028`).
- **Text editing entrance (`DEC-011`)**:
  - No inline live WYSIWYG text editing while reading.
  - Provide a clear **`Edit text`** button/menu action that opens the dedicated Text Editor view (see §3.4).

### 3.3 Floating Popover
On desktop and tablet/mobile viewports, clicking a word opens a **floating popover** positioned near the clicked span (repositioned cleanly to stay within the viewport). Users can drag the popover's header bar to reposition it anywhere inside the viewport while reading; clicking a new word resets it near the new anchor.

#### State A: Annotated Span (Read-Only Default — `DEC-010`)
- Always opens **read-only** (no active form inputs).
- Displays:
  1. **Surface word/phrase** and linked **headword (`lemma`)** when different (e.g., `ging` → `gehen`).
  2. **`Explanation`** — resolved from the linked Personal Dictionary entry for this text's language (if linked and present).
  3. **`Here:`** — the occurrence-specific note (e.g., `"Präteritum (simple past), 3rd person singular — 'he went'."`). Omitted if empty.
  4. **`Details`** — a compact trigger/disclosure (link or expandable row) to view the dictionary entry's `details` without cluttering the quick lookup.
  5. Actions:
     - **`Edit`** button (switches popover to Edit mode).
     - **`Import explanation from…`** quick button (opens the dictionary supplement picker for the headword/surface word).
- Clicking outside or pressing `Esc` closes the popover.

#### State B: Unannotated Word / Span (Direct `Add Note` — `DEC-005`, `DEC-027`)
- **Never attaches automatically.**
- Opens directly into the **`Add Note`** form with no `"Not annotated yet"` placeholder copy:
  - If an exact Personal Dictionary match exists, shows a compact read-only match card with an explicit **`Attach`** button at the top.
  - **`Headword`** (no placeholder, `autoComplete="off"`, right-side triangle button `▾` to toggle stored entries — never auto-pops on focus). Leaving **`Headword`** blank on save defaults it to the selected word so `Explanation`/`Details` are never lost.
  - **`Explanation`** and **`Here:`** (no placeholders) plus collapsible **`Details`**.
  - Actions: **`Save`**, **`Cancel`**, **`Import Explanation From…`**.
  - Appended at the bottom: **`Link Existing Headword`** (`autoComplete="off"`, right-side triangle button `▾` to toggle stored entries).

#### Footnote Note Citations (`*` — `DEC-027`)
- A fixed-position **`* Note`** button stays visible while scrolling in Reading Mode.
- Clicking **`* Note`** arms insertion mode (`Click a word to place *`). Clicking any word inserts a position-based **`[^id]`** marker right after that word in `bodyMarkup` (outside `{{surface|id}}` spans, so editing/deleting the word never breaks the citation), renders a clickable superscript **`*`** pill badge, and automatically opens the draggable **`NoteCitationPopover`** with **`New Note`** and **`Attach Existing Note`** tabs.
- Clicking a linked **`*`** shows the note's **`Header`** and **`Content`** with **`Edit`**, **`Change Note`**, and **`Remove Citation`**.

#### State C: Edit Mode (Entered via **`Edit`** on Annotated Spans)
- Editable fields:
  - **`Headword`** — searchable via explicit right-side triangle button (`▾`), no auto-popup `<datalist>`. Blank on save defaults to the current word.
  - **`Explanation`** — edits the Personal Dictionary entry's `explanation` (no placeholder text).
  - **`Here:`** — edits the occurrence-specific contextual note (no placeholder text).
  - **`Details`** — collapsible editor for extended dictionary metadata (IPA, POS, examples, notes, tags).
- Actions:
  - **`Import explanation from…`** — opens the provider lookup picker and inserts/appends the chosen definition into **`Explanation`** (or optionally **`Here:`** / **`Details`**) without overwriting unless confirmed.
  - **Save** / **Cancel**.
  - **Remove annotation** (removes the `{{surface|id}}` link from the text; does **not** delete the Personal Dictionary entry).

### 3.4 Dedicated `Edit text` Mode
- Entered explicitly via **`Edit text`** in the Reader.
- Shows:
  - Metadata fields: **Title**, **Language**, optional **Tags**, optional **Source**.
  - Raw canonical body markup editor using the exact `{{surface|id}}` syntax defined in [formats.md](./formats.md).
- Editing the text directly with `{{surface|id}}` markers ensures typos can be fixed and paragraphs added without ever breaking annotation anchors or introducing character-offset bugs.
- Shows live validation warnings if an `{{surface|id}}` tag references a missing annotation ID or an annotation ID is orphaned (offers to keep or clean up orphaned annotations on save).
- Save returns cleanly to the Reader view.

## 4. Pillar 2: Personal Dictionary

### 4.1 Language Scoping (`DEC-006`)
- Every dictionary is strictly scoped to a single ISO language code (e.g., `de`, `fr`, `es`, `en`, `la`).
- A language switcher selects the active dictionary. Words with identical spelling in different languages (e.g., English `gift` vs. German `Gift`) are completely separate entries.

### 4.2 Dictionary List & Entry View (`DEC-010`)
- Fast local search by headword or text inside `Explanation` / `Details`.
- Selecting or viewing an entry in the Personal Dictionary displays:
  - **Headword**
  - **`Explanation`**
  - **`Details`** (shown **directly** here — unlike the compact floating popover)
  - Optional metadata: `updatedAt` timestamp and count of linked annotations in local texts (clickable jump to occurrences is a nice-to-have for later milestones).
- Actions:
  - **New entry**
  - **`Edit`** (edit `headword`, `Explanation`, `Details`, or run **`Import explanation from…`**)
  - **Delete entry** (creates a tombstone for safe WebDAV sync; does not erase `Here:` notes in texts)

### 4.3 Local-Only Conflicts View (`DEC-014`)
- Appears as a badge/banner and dedicated tab/section whenever importing an AI-authored text or Personal Dictionary batch produces one or more conflicts.
- **Definition of a conflict**: An imported entry matches an existing entry (same `language` + normalized `headword`) whose **`explanation`** differs meaningfully from the existing local `explanation` (after trimming/normalizing whitespace).
- **Guarantees**:
  - Existing local entry is **never** silently overwritten.
  - Conflicts are displayed **locally on that device only** and are **never synced to WebDAV**.
- For each conflict, show side-by-side:
  - **Current** `Explanation` (and `Details` if relevant)
  - **Incoming** `Explanation` (plus source file/title and timestamp)
- Resolution actions:
  - **Keep current** (dismisses conflict)
  - **Use incoming** (replaces local dictionary entry's `explanation`, bumps `updatedAt`, syncs updated entry to WebDAV, dismisses conflict)
  - **Merge / Edit manually** (opens inline editor pre-filled so the user can combine both, saves & bumps `updatedAt`, dismisses conflict)

## 5. AI Import Flows

Users can import in either mode (**`Annotated Text (.linguae.md)`** or **`Personal Dictionary Batch (.yaml / .json)`**) via two distinct blocks:

1. **`Choose Files`** — Custom English **`Select Files`** button (never OS-localized native file-picker text). Supports selecting multiple files in one dialog **and** accumulating files across multiple selections without overwriting. Each selected file is listed below with a **`×`** remove button; no file content is shown automatically. Clicking one chosen file displays its content in the single-file **`Contents`** preview inside this block. No `Source Label` field is shown (filenames are used automatically).
2. **`Paste Contents`** — Separate block directly below `Choose Files` for pasting raw `.linguae.md` or `.linguae-dict.yaml` / `.json` text directly.

Import rules:
1. **Annotated Texts (`.linguae.md`)** — adds each text to the library, links all `{{surface|id}}` annotations, auto-adds any **missing** dictionary entries (`lemma` + `explanation` + optional `details`), and records **local-only conflicts** if any incoming `explanation` differs from an existing entry.
2. **Personal Dictionary Batches (`.linguae-dict.yaml` or `.linguae-dict.json`)** — auto-adds missing entries for `language`, leaves matching entries untouched (optionally filling empty `details`), and records **local-only conflicts** when `explanation` differs.

Import must present a clear summary after completion:
- Batch processed counts (succeeded / failed / total) and **`Open Text`** buttons for added texts
- New dictionary entries added
- Unchanged existing entries
- Local-only conflicts flagged (with direct **`Review Local Conflicts`** link)
- Any per-file parse/validation errors (line-level or entry-level messages; never silently drop data)

Full format specifications live in [formats.md](./formats.md).

## 6. Dictionary Supplements (`DEC-015`)

Real dictionaries are lightweight supplements — **not** the primary annotation engine.

- **`Import explanation from…`** queries enabled `DictionaryProvider` implementations for the current language and headword/surface word:
  1. **Wiktionary Online API** (built-in, requires internet; clearly reports offline/not-found errors).
  2. **StarDict (from WebDAV folder)** — reads StarDict dictionaries (`.ifo`, `.idx`, `.dict` / `.dict.dz`) placed in the configured WebDAV `<webdav-root>/stardict/` folder, downloaded and cached locally for offline lookup.
  3. **Custom future providers** — pluggable through the `DictionaryProvider` interface.
- Lookup results show source name, headword, part of speech (if available), and candidate definitions. Selecting a result inserts it into **`Explanation`** (or optionally appends to **`Details`**) for review before saving.

## 7. Sync & Settings

- **WebDAV settings**: Server URL, root folder path (e.g., `/linguae/`), username, password/app-token (stored securely per platform), StarDict folder path (default `<webdav-root>/stardict/`).
- **Sync controls**:
  - Manual **Sync now** button.
  - Last sync timestamp, current status (Idle / Syncing / Offline / Error), and clear error messages.
  - Explicit UI note confirming that **unresolved import conflicts are local-only and are not synced**.
- **Reading preferences**:
  - Default state for the annotated-span highlight toggle (**`OFF`** by default).
  - Font size / line height / reading width (kept simple).
- **StarDict cache management**:
  - List dictionaries discovered in `<webdav-root>/stardict/`.
  - Download / update / remove local cache per dictionary with storage size shown.
- **No public server required**: Settings never assume a hardcoded server URL; everything points to the user's own WebDAV endpoint.
