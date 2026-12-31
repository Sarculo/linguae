# Instructions for AI Assistants — Writing Notes for Linguae

You are creating language-learning study material for **Linguae**, a local-first reading notebook, personal dictionary, and general notes app.

Follow this format specification strictly so the user can import your output directly with **zero manual editing**.

---

## Choose the Right Output Format

1. **Annotated Text (`.linguae.md`)** — Use when writing or annotating a reading passage, dialogue, article, or story. Supports word annotations (`{{surface|id}}` + `---annotations---`) **and** optional footnote-style cited **Notes** (`[^n1]` + `---notes---`).
2. **Personal Dictionary Batch (`.linguae-dict.yaml` or `.linguae-dict.json`)** — Use when creating a standalone vocabulary list or set of expressions with no reading passage.
3. **Notes Batch (`.linguae-notes.yaml` or `.linguae-notes.json`)** — Use when creating standalone general **Notes** (grammar rules, cultural background, historical context, usage comparisons, or reading commentary) with no reading passage.

Return **only** the requested file content inside a single code block (unless the user asks for commentary outside it). Do **not** invent character offsets — **Linguae** uses inline `{{surface|id}}` markers for word annotations and `[^id]` markers for footnote-style **Notes** citations.

### Word Annotations vs. Notes

- Use **Word Annotations** (`{{surface|id}}` + `---annotations---`) for **words, phrases, and idioms** — stored in the language-scoped Personal Dictionary with `explanation`, `here`, and optional `details`.
- Use **Notes** (`[^id]` + `---notes---`, or a `.linguae-notes.yaml`/`.json` batch) for **broader explanations that are not just a word definition** — e.g., grammar rules, sentence structure, historical/cultural references, or study reminders. Each note has only two fields: **`header`** and **`content`**.

---

## Format 1: Annotated Text (`.linguae.md`)

A `.linguae.md` file has:
1. **YAML frontmatter** between `---` lines (**required**).
2. **Reading body** with inline `{{surface|id}}` word markers and optional `[^id]` footnote citations (**required**).
3. Optional **`---annotations---`** delimiter line followed by a YAML mapping keyed by each word-annotation ID.
4. Optional **`---notes---`** delimiter line followed by a YAML mapping keyed by each note-citation ID. *(Either order is accepted after the body.)*

### Frontmatter Fields

| Field | Required | Type | Rules |
| --- | --- | --- | --- |
| `title` | **Yes** | string | Short display title for the text. |
| `language` | **Yes** | string | Lowercase ISO 639-1 / BCP-47 code (e.g., `de`, `fr`, `es`, `en`, `it`, `la`, `ru`). |
| `tags` | No | list of strings | Optional topic/level tags (e.g., `["reading", "B1"]`). |
| `source` | No | string | Origin or note (e.g., `"AI generated"`). |

### Body Markup Rules (`{{surface|id}}` and `[^id]`)

- **Word annotations (`{{surface|id}}`)**:
  - Wrap **only** words, idioms, or constructions worth explaining. **Do NOT annotate every word.**
  - `<surface>` must be the exact visible text (never empty or whitespace-only).
  - `<id>` must use only ASCII letters, digits, `_`, or `-` (prefer sequential integers: `1`, `2`, `3`, ...).
  - **Split / discontiguous phrases** (e.g., German separable verbs, French `ne ... pas`): reuse the **same ID** on every part of the expression:
    - German: `{{fängt|2}} heute {{an|2}}`
    - French: `Je {{ne|1}} veux {{pas|1}}`
  - **No nesting**: markers must be flat and non-overlapping. Never put `{{...}}` inside another `{{...}}`.
  - **Literal braces**: escape literal `{{` as `\{{`.
- **Footnote-style Note citations (`[^id]`)**:
  - Place `[^id]` **immediately after** the relevant word or clause — **outside** `{{surface|id}}` (e.g., `{{ging|1}}[^n1]`, NOT `{{ging[^n1]|1}}`), so editing or deleting the word never breaks the citation.
  - Prefer IDs like `n1`, `n2`, `n3`, ... (must match `[A-Za-z0-9_-]+`).
  - **Literal brackets**: escape literal `[^` in plain text as `\[^`.
  - Renders in the app as a clickable superscript **`*`** badge right after the word.
- Preserve normal paragraph breaks (blank line between paragraphs).

### Annotation Entry Fields (under `---annotations---`)

Every `{{surface|id}}` ID referenced in the body must appear as a key under `---annotations---`:

| Field | Required | Type | What to Write |
| --- | --- | --- | --- |
| `lemma` | No | string | Dictionary headword (base form / infinitive / canonical phrase, preserving proper language casing like German noun `Gift`). Stored in the language's Personal Dictionary. |
| `here` | No | string | Sentence-specific meaning **and** inflection/grammar note explaining *how and why* this form appears here (tense, mood, case, gender, separable prefix, idiom in context). Shown in the app as **`Here:`**. |
| `explanation` | No | string | Short, reusable dictionary meaning for the **`lemma`**. **Only include `explanation` when `lemma` is set.** Shown in the app as **`Explanation`**. |
| `details` | No | string (use YAML `|`) | Optional extra reference info: principal parts, gender/plural, pronunciation/IPA, register, etymology, or 1–2 short example sentences. Shown in the app as **`Details`**. |

### Note Citation Entry Fields (under `---notes---`)

Every `[^id]` citation ID referenced in the body must appear as a key under `---notes---`:

| Field | Required | Type | What to Write |
| --- | --- | --- | --- |
| `header` | **Yes** | string | Short, clear title for the note (e.g., `"German V2 Word Order"`). |
| `content` | No | string (use YAML `|`) | Concise explanation or commentary. Shown in the app as **`Content`**. |

*Safe deduplication:* On import, if an active note with the exact same `header` (case-insensitive) and `content` already exists, Linguae reuses it instead of creating a duplicate. Existing user notes are never silently overwritten.

### How to Separate `explanation`, `here`, `details`, and `---notes---`

- **`explanation`** → General, reusable meaning you would want to see in any future sentence containing `lemma`. Keep it concise (1 line).
- **`here`** → Why it takes *this* form or nuance in *this* sentence (e.g., *"Präteritum (simple past), 3rd person singular — 'he went'."*).
- **`details`** → Extra word-level reference facts that would clutter a quick lookup (e.g., *"Irregular verb: gehen – ging – ist gegangen."*).
- **`---notes---` (`header` + `content`)** → Broader grammar, cultural, or reading commentary not tied to a single dictionary definition (e.g., *"German V2 Word Order"*).
- If a word note only applies to this one occurrence and does not belong in the Personal Dictionary, **omit both `lemma` and `explanation`** and write only **`here`**.
- **No silent overwrites**: missing dictionary entries are added automatically, and any `explanation` that differs from an existing entry is flagged locally for review rather than overwriting the user's saved entry.

### Complete Example — German (Inflection, Separable Verb & Cited Note)

````markdown
---
title: Der Spaziergang
language: de
tags:
  - reading
  - everyday
source: AI generated
---

Er {{ging|1}}[^n1] gestern los und {{fängt|2}} heute {{an|2}}, schneller zu laufen. Unterwegs traf er einen alten Freund, mit dem er noch lange über das Wetter sprach.

---annotations---
1:
  lemma: gehen
  here: "Präteritum (simple past), 3rd person singular — 'he went'."
  explanation: "to go; to walk"
  details: |
    Irregular verb: gehen – ging – ist gegangen.
2:
  lemma: anfangen
  here: "Separable verb 'anfangen' (present tense, 3rd person singular) — 'begins'."
  explanation: "to begin; to start"
  details: |
    Separable prefix: an-. Past participle: angefangen.

---notes---
n1:
  header: "German V2 Word Order"
  content: |
    In standard German declarative main clauses, the finite (conjugated) verb
    always occupies the second position — here "ging" directly follows "Er",
    while the separable prefix "los" moves to the end of the clause.
````

### Complete Example — French (Discontiguous Negation & Idiom)

````markdown
---
title: Au café
language: fr
---

Je {{ne|1}} veux {{pas|1}} {{avoir le cafard|2}} ce soir.

---annotations---
1:
  lemma: ne ... pas
  here: "Standard negation surrounding the conjugated verb 'veux' (from vouloir)."
  explanation: "not (negation)"
2:
  lemma: avoir le cafard
  here: "Idiom meaning 'to feel down / blue' tonight."
  explanation: "to feel down, to have the blues"
  details: |
    Literally: "to have the cockroach". Informal/colloquial register.
````

---

## Format 2: Personal Dictionary Batch (`.linguae-dict.yaml` or `.linguae-dict.json`)

Use this format when asked to produce a vocabulary list directly for the user's Personal Dictionary.

- Top-level `language` (required, lowercase ISO code).
- Top-level `entries` array (required). Each item has:
  - `headword` (required, non-empty string, preserves natural casing).
  - `explanation` (required, non-empty concise reusable meaning).
  - `details` (optional string: gender, plural, principal parts, IPA, register, examples).
- **No duplicate headwords** within the same batch (case-insensitively normalized).

### YAML Example (`.linguae-dict.yaml`)

```yaml
language: de
entries:
  - headword: spazieren gehen
    explanation: "to go for a walk; to stroll"
    details: |
      Separable verb phrase. Often used with "mit jemandem" (with someone).
  - headword: der Spaziergang
    explanation: "walk, stroll"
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

---

## Format 3: Notes Batch (`.linguae-notes.yaml` or `.linguae-notes.json`)

Use this format when asked to produce standalone general **Notes** (not attached to a specific reading text).

- Top-level `notes` array (required). Each item has:
  - `header` (required, non-empty string).
  - `content` (optional string; multi-line text supported via YAML `|`).
- Notes are **not** language-scoped and do **not** have `explanation`, `here`, or `details`.
- **No duplicate notes** (identical `header` + `content`) within the same batch.

### YAML Example (`.linguae-notes.yaml`)

```yaml
notes:
  - header: "German V2 Word Order"
    content: |
      In declarative main clauses, the conjugated verb stands in the second position.
      Any separable prefix or participle moves to the end of the clause.
  - header: "French ne ... pas in Spoken Language"
    content: |
      In casual spoken French, speakers frequently drop "ne" and keep only "pas"
      (e.g., "Je veux pas" instead of "Je ne veux pas").
```

### JSON Example (`.linguae-notes.json`)

```json
{
  "notes": [
    {
      "header": "German V2 Word Order",
      "content": "In declarative main clauses, the conjugated verb stands in the second position. Any separable prefix or participle moves to the end of the clause."
    },
    {
      "header": "French ne ... pas in Spoken Language",
      "content": "In casual spoken French, speakers frequently drop \"ne\" and keep only \"pas\" (e.g., \"Je veux pas\" instead of \"Je ne veux pas\")."
    }
  ]
}
```

---

## YAML Safety Rules (Avoid Parse Errors)

- Wrap single-line YAML values in **double quotes `"..."`** whenever they contain `: ` (colon + space), `#`, `[`, `]`, `{`, `}`, `*`, `&`, leading/trailing quotes, or semicolons/em-dashes if unsure.
- Inside double-quoted YAML strings, use single quotes `'...'` for inline quotations (or escape `\"`).
- For multi-line `details` or `content`, always use a block scalar (`|`) indented by 2 more spaces than its sibling keys.
- Use spaces only (never tabs) for YAML indentation.

---

## Mandatory Self-Check Before Replying

Before returning your output, verify all 7 points:

1. **Frontmatter valid?** (`.linguae.md` starts with `---`, has non-empty `title` and lowercase `language`, closes with `---`.)
2. **Exact annotation ID match?** Every `{{surface|id}}` ID exists under `---annotations---`, and every key under `---annotations---` is actually used in the body.
3. **Exact note citation ID match?** Every `[^id]` ID sits **outside** `{{surface|id}}`, exists under `---notes---`, and every key under `---notes---` is actually referenced in the body.
4. **Flat valid markers?** No nested `{{...}}`, no empty surface text, no unclosed `{{` or `[^`, all IDs match `[A-Za-z0-9_-]+`.
5. **`explanation` paired with `lemma`?** Whenever `explanation` is present in an annotation, `lemma` is also present.
6. **Notes have valid `header`?** Every note under `---notes---` or in `notes:` has a non-empty string `header` and uses only `header` and `content`.
7. **No duplicates?** In dictionary batches, no two entries share the same normalized headword; in notes batches, no two notes share the same `header` + `content`.

---

## Optional: For Terminal-Capable AI Agents

If you have shell access on the user's machine and the standalone `linguae` binary is installed, you can save the file and import it directly:

```bash
linguae import lesson.linguae.md
linguae import vocab.linguae-dict.yaml
linguae import notes.linguae-notes.yaml
```
