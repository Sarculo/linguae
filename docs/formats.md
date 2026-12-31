# Formats Specification — Linguae

This document is the authoritative specification for all file formats used by **Linguae**. It is intentionally self-contained so it can be pasted directly into an external AI agent's context when authoring study material.

## 1. AI Annotated Text Format (`.linguae.md`)

Designed so humans and AI agents **never** have to count character offsets (`DEC-012`).

### Structure

A `.linguae.md` file has:
1. **YAML frontmatter** delimited by `---` lines.
2. **Annotated body text** using `{{surface|id}}` inline word markers and optional `[^id]` footnote citations.
3. Optional **`---annotations---`** delimiter followed by a **YAML mapping** keyed by annotation ID.
4. Optional **`---notes---`** delimiter followed by a **YAML mapping** keyed by note citation ID (`header` + optional `content`). *(Either order is accepted after the body.)*

### Complete Example (German — inflection & separable verb)

````markdown
---
title: Der Spaziergang
language: de
tags:
  - reading
  - everyday
source: AI generated
---

Er {{ging|1}} gestern los und {{fängt|2}} heute {{an|2}}, schneller zu laufen.

---annotations---
1:
  lemma: gehen
  here: Präteritum (simple past), 3rd person singular — "he went".
  explanation: to go; to walk
  details: |
    Irregular verb: gehen – ging – ist gegangen.
2:
  lemma: anfangen
  here: Separable verb "anfangen" (present tense, 3rd person singular) — "begins".
  explanation: to begin; to start
  details: |
    Separable prefix: an-. Past participle: angefangen.
````

### Complete Example (French — multi-word idiom & discontiguous negation)

````markdown
---
title: Au café
language: fr
---

Je {{ne|1}} veux {{pas|1}} {{avoir le cafard|2}} ce soir.

---annotations---
1:
  lemma: ne ... pas
  here: Standard negation surrounding the conjugated verb "veux" (from vouloir).
  explanation: not (negation)
2:
  lemma: avoir le cafard
  here: Idiom meaning "to feel down / blue" tonight.
  explanation: to feel down, to have the blues
  details: |
    Literally: "to have the cockroach". Informal/colloquial register.
````

### Field Rules

#### Frontmatter
| Field | Required | Type | Notes |
| --- | --- | --- | --- |
| `title` | Yes | string | Display title in library |
| `language` | Yes | string | Lowercase ISO 639-1 / BCP-47 code (e.g., `de`, `fr`, `es`, `en`) |
| `tags` | No | string[] | Optional library tags |
| `source` | No | string | Attribution or origin note |

#### Body Markup (`{{surface|id}}`)
- Syntax: `{{<surface>|<id>}}` where:
  - `<surface>` is the exact text displayed in the reading view (single word or multi-word phrase, never empty).
  - `<id>` matches a key under `---annotations---` (recommended: simple integers `1`, `2`, `3`, ... or short alphanumeric IDs `[A-Za-z0-9_-]+`).
- **Discontiguous phrases**: Reuse the **same `<id>`** on multiple markers (e.g., `{{fängt|2}} ... {{an|2}}`). Clicking either part opens annotation `2`.
- **Nested markers**: **Not supported** in schema v1. Markers must be flat and non-overlapping.
- **Escaping literal braces**: Write `\{{` to display a literal `{{` in body text.

#### Annotation Entries (under `---annotations---`)
Every ID key maps to an object:

| Field | Required | Type | Purpose |
| --- | --- | --- | --- |
| `lemma` | No | string | Headword linking to the language's Personal Dictionary. If omitted, the annotation holds only `here` (no dictionary entry is created). |
| `here` | No | string | Contextual meaning for this specific occurrence (UI: **`Here:`**). Inflection/tense/case notes belong here. |
| `explanation` | No | string | Reusable dictionary meaning (UI: **`Explanation`**). Used only if `lemma` is set: auto-added if missing, or flagged as a **local-only conflict** if differing from the existing entry. |
| `details` | No | string | Optional Markdown/text metadata (UI: **`Details`**): IPA, part of speech, conjugation/declension, examples, etymology, tags. |

*Note on YAML keys*: Numeric IDs (`1`, `2`) are normalized to strings (`"1"`, `"2"`) during parsing.

### Validation Rules
- Missing `title` or `language` → import error (reject file).
- `{{surface|id}}` referencing an ID absent from `---annotations---` → validation error (reject or flag line clearly; never silently strip text).
- ID present in `---annotations---` but unused in body → warning (imported safely or dropped only if user chooses).
- Empty `surface` or unclosed `{{` → validation error with line/column number.
- `explanation` supplied without `lemma` → validation warning (either provide `lemma` or move text into `here`).

## 2. AI Personal Dictionary Batch Format (`.linguae-dict.yaml` / `.linguae-dict.json`)

Used when AI agents prepare vocabulary lists directly for the Personal Dictionary (`DEC-013`).

### YAML Example (`.linguae-dict.yaml`)

```yaml
language: de
entries:
  - headword: spazieren gehen
    explanation: to go for a walk; to stroll
    details: |
      Separable verb phrase. Often used with "mit jemandem" (with someone).
  - headword: der Spaziergang
    explanation: walk, stroll
    details: |
      Noun (m.), plural: die Spaziergänge.
```

### JSON Example (`.linguae-dict.json`)

```json
{
  "language": "de",
  "entries": [
    {
      "headword": "spazieren gehen",
      "explanation": "to go for a walk; to stroll",
      "details": "Separable verb phrase. Often used with \"mit jemandem\" (with someone)."
    },
    {
      "headword": "der Spaziergang",
      "explanation": "walk, stroll",
      "details": "Noun (m.), plural: die Spaziergänge."
    }
  ]
}
```

### Merge & Local-Only Conflict Semantics (`DEC-014`)

Applies identically to dictionary entries arriving via **`.linguae.md`** *or* **`.linguae-dict.yaml`/`.json`**:

| Existing Entry? | Incoming vs. Existing `explanation` | Action |
| --- | --- | --- |
| No (missing) | — | **Auto-add** entry (`headword`, `explanation`, optional `details`) to the language's Personal Dictionary. |
| Yes | Identical (after trimming/collapsing whitespace) | **No conflict.** Keep existing `explanation`. If existing `details` is empty and incoming `details` is non-empty, fill `details`. Otherwise leave untouched. |
| Yes | Incoming `explanation` is empty/omitted | **No conflict.** Do not overwrite existing entry. |
| Yes | **Different** non-empty `explanation` | **Flag local-only conflict (`LocalConflict`).** Do **NOT** overwrite the existing entry. Store conflict locally only — **never sync it to WebDAV**. |

Duplicate normalized headwords inside the *same* import batch produce a validation warning; the first entry wins or conflicts are flagged clearly.

## 2.5 AI Standalone Notes Batch Format (`.linguae-notes.yaml` / `.linguae-notes.json`)

Used when AI agents prepare standalone general **Notes** (grammar rules, cultural context, reading commentary) with no reading passage (`DEC-029`).

```yaml
notes:
  - header: "German V2 Word Order"
    content: |
      In declarative main clauses, the conjugated verb stands in the second position.
```

JSON equivalent: `{ "notes": [{ "header": "...", "content": "..." }] }`.
Each note has only `header` (required) and `content` (optional). Existing user notes are never silently overwritten; exact `header` (case-insensitive) + `content` matches are reused/deduplicated on import.

## 3. Canonical WebDAV JSON Files (`schemaVersion: 1`)

These are written and synced by **Linguae** itself (humans and AI agents normally use Formats 1 & 2 above for authoring).

### `meta.json`
```json
{
  "schemaVersion": 1,
  "app": "linguae",
  "createdAt": "2026-12-30T10:00:00.000Z",
  "updatedAt": "2026-12-30T10:00:00.000Z"
}
```

### `texts/<text-id>.json`
```json
{
  "schemaVersion": 1,
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "title": "Der Spaziergang",
  "language": "de",
  "tags": ["reading", "everyday"],
  "source": "AI generated",
  "bodyMarkup": "Er {{ging|1}} gestern los und {{fängt|2}} heute {{an|2}}, schneller zu laufen.",
  "annotations": {
    "1": {
      "lemma": "gehen",
      "here": "Präteritum (simple past), 3rd person singular — \"he went\".",
      "createdAt": "2026-12-30T10:00:00.000Z",
      "updatedAt": "2026-12-30T10:00:00.000Z"
    },
    "2": {
      "lemma": "anfangen",
      "here": "Separable verb \"anfangen\" (present tense, 3rd person singular) — \"begins\".",
      "createdAt": "2026-12-30T10:00:00.000Z",
      "updatedAt": "2026-12-30T10:00:00.000Z"
    }
  },
  "createdAt": "2026-12-30T10:00:00.000Z",
  "updatedAt": "2026-12-30T10:00:00.000Z",
  "deletedAt": null
}
```

### `dictionaries/<lang>.json`
```json
{
  "schemaVersion": 1,
  "language": "de",
  "entries": {
    "gehen": {
      "headword": "gehen",
      "explanation": "to go; to walk",
      "details": "Irregular verb: gehen – ging – ist gegangen.",
      "createdAt": "2026-12-30T10:00:00.000Z",
      "updatedAt": "2026-12-30T10:00:00.000Z",
      "deletedAt": null
    }
  },
  "updatedAt": "2026-12-30T10:00:00.000Z"
}
```

### `notes/<note-id>.json`
```json
{
  "schemaVersion": 1,
  "id": "note-uuid",
  "header": "Verb Position Rule",
  "content": "In German main clauses, the conjugated verb stands in the second position.",
  "createdAt": "2026-12-31T10:00:00.000Z",
  "updatedAt": "2026-12-31T10:00:00.000Z",
  "deletedAt": null
}
```

Position-based footnote citations in `TextDocument.bodyMarkup` use **`[^<id>]`** (e.g., `Er {{ging|1}}[^n1] gestern.`), mapped via `TextDocument.noteCitations["n1"] = { "noteId": "note-uuid", "createdAt": "...", "updatedAt": "..." }`. Escape literal `[^` in plain text as `\[^`.

## 4. Copy-Pasteable AI Authoring Prompt Template

You can hand this prompt directly to any external AI agent:

````text
Write an annotated language-learning text in the Linguae `.linguae.md` format:

1. Start with YAML frontmatter containing `title`, `language` (lowercase ISO code), and optional `tags` and `source`.
2. In the body, wrap ONLY words or phrases worth explaining using `{{surface|id}}` (e.g., `{{ging|1}}`).
   - Do NOT annotate trivial/unneeded words.
   - For split/discontiguous phrases (like German separable verbs or French `ne ... pas`), reuse the same numeric ID on each part (e.g., `{{fängt|2}} ... {{an|2}}`).
   - Do NOT nest `{{...}}` markers. Never compute character offsets.
3. After a `---annotations---` line, output a YAML mapping keyed by each ID:
   - `lemma`: the dictionary headword (base form / infinitive / idiom).
   - `here`: concise contextual meaning for this sentence, including why/how the word is inflected.
   - `explanation`: concise reusable dictionary definition for the `lemma`.
   - `details`: (optional, block scalar `|`) brief grammar notes, principal parts, IPA, or examples.
4. (Optional) For broader grammar, cultural, or reading commentary not tied to a word definition, place a footnote citation `[^n1]` directly after the relevant word (**outside** `{{surface|id}}`) and add a `---notes---` YAML mapping with `header` and `content` (block scalar `|`).

Topic / text request: <DESCRIBE TOPIC, LEVEL, LANGUAGE, LENGTH>
````
