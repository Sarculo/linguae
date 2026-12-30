# Instructions for AI Assistants — Writing Notes for `linguae`

You are creating language-learning study material for **linguae**, a local-first reading notebook and personal dictionary app.

Follow this format specification strictly so the user can import your output directly with **zero manual editing**.

---

## Choose the Right Output Format

1. **Annotated Text (`.linguae.md`)** — Use when writing or annotating a reading passage, dialogue, article, or story.
2. **Personal Dictionary Batch (`.linguae-dict.yaml` or `.linguae-dict.json`)** — Use when creating a standalone vocabulary list or set of expressions with no reading passage.

Return **only** the requested file content inside a single code block (unless the user asks for commentary outside it). Do **not** invent character offsets — **linguae** uses inline `{{surface|id}}` markers.

---

## Format 1: Annotated Text (`.linguae.md`)

A `.linguae.md` file has **three parts** in this exact order:

1. **YAML frontmatter** between `---` lines.
2. **Reading body** with inline `{{surface|id}}` markers.
3. A standalone line reading **`---annotations---`**, followed by a **YAML mapping** keyed by each annotation ID.

### Frontmatter Fields

| Field | Required | Type | Rules |
| --- | --- | --- | --- |
| `title` | **Yes** | string | Short display title for the text. |
| `language` | **Yes** | string | Lowercase ISO 639-1 / BCP-47 code (e.g., `de`, `fr`, `es`, `en`, `it`, `la`, `ru`). |
| `tags` | No | list of strings | Optional topic/level tags (e.g., `["reading", "B1"]`). |
| `source` | No | string | Origin or note (e.g., `"AI generated"`). |

### Body Markup Rules (`{{surface|id}}`)

- Wrap **only** words, idioms, or constructions worth explaining as `{{surface|id}}`.
  - **Do NOT annotate every word** or trivial basic words the learner already knows.
- `<surface>` must be the exact visible text (never empty or whitespace-only).
- `<id>` must use only ASCII letters, digits, `_`, or `-` (prefer simple sequential integers: `1`, `2`, `3`, ...).
- **Split / discontiguous phrases** (e.g., German separable verbs, French `ne ... pas`): reuse the **same ID** on every part of the expression:
  - German: `{{fängt|2}} heute {{an|2}}`
  - French: `Je {{ne|1}} veux {{pas|1}}`
- **No nesting**: markers must be flat and non-overlapping. Never put `{{...}}` inside another `{{...}}`.
- **Literal braces**: if the body text itself needs to display `{{`, escape it as `\{{`.
- Preserve normal paragraph breaks (blank line between paragraphs).

### Annotation Entry Fields (under `---annotations---`)

Each ID referenced in the body must appear as a key under `---annotations---`:

| Field | Required | Type | What to Write |
| --- | --- | --- | --- |
| `lemma` | No | string | Dictionary headword (base form / infinitive / canonical phrase, preserving proper language casing like German noun `Gift`). Stored in the language's Personal Dictionary. |
| `here` | No | string | Sentence-specific meaning **and** inflection/grammar note explaining *how and why* this form appears here (tense, mood, case, gender, separable prefix, idiom in context). Shown in the app as **`Here:`**. |
| `explanation` | No | string | Short, reusable dictionary meaning for the **`lemma`**. **Only include `explanation` when `lemma` is set.** Shown in the app as **`Explanation`**. |
| `details` | No | string (use YAML `|`) | Optional extra reference info: principal parts, gender/plural, pronunciation/IPA, register, etymology, or 1–2 short example sentences. Shown in the app as **`Details`**. |

### How to Separate `explanation`, `here`, and `details`

- **`explanation`** → General, reusable meaning you would want to see in any future sentence containing `lemma`. Keep it concise (1 line).
- **`here`** → Why it takes *this* form or nuance in *this* sentence (e.g., *"Präteritum (simple past), 3rd person singular — 'he went'."*).
- **`details`** → Extra reference facts that would clutter a quick lookup (e.g., *"Irregular verb: gehen – ging – ist gegangen."*).
- If a note only applies to this one occurrence and does not belong in the Personal Dictionary, **omit both `lemma` and `explanation`** and write only **`here`**.
- **Never overwrite anxiety**: when the user imports your file, missing dictionary entries are added automatically, and any `explanation` that differs from an existing entry is flagged locally for review rather than overwriting the user's saved entry.

### Complete Example — German (Inflection & Separable Verb)

````markdown
---
title: Der Spaziergang
language: de
tags:
  - reading
  - everyday
source: AI generated
---

Er {{ging|1}} gestern los und {{fängt|2}} heute {{an|2}}, schneller zu laufen. Unterwegs traf er einen alten Freund, mit dem er noch lange über das Wetter sprach.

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

## YAML Safety Rules (Avoid Parse Errors)

- Wrap single-line YAML values in **double quotes `"..."`** whenever they contain `: ` (colon + space), `#`, `[`, `]`, `{`, `}`, `*`, `&`, leading/trailing quotes, or semicolons/em-dashes if unsure.
- Inside double-quoted YAML strings, use single quotes `'...'` for inline quotations (or escape `\"`).
- For multi-line `details`, always use a block scalar (`details: |`) indented by 2 more spaces than its sibling keys.
- Use spaces only (never tabs) for YAML indentation.

---

## Mandatory Self-Check Before Replying

Before returning your output, verify all 5 points:

1. **Frontmatter valid?** (`.linguae.md` starts with `---`, has non-empty `title` and lowercase `language`, closes with `---`.)
2. **Exact ID match?** Every `{{surface|id}}` ID exists under `---annotations---`, and every key under `---annotations---` is actually used in the body.
3. **Flat valid markers?** No nested `{{...}}`, no empty surface text, no unclosed `{{`, IDs match `[A-Za-z0-9_-]+`.
4. **`explanation` paired with `lemma`?** Whenever `explanation` is present in an annotation, `lemma` is also present.
5. **No duplicates?** In dictionary batches, no two entries share the same normalized headword.

---

## Optional: For Terminal-Capable AI Agents

If you have shell access on the user's machine and the standalone `linguae` binary is installed, you can save the file (e.g., `lesson.linguae.md` or `vocab.linguae-dict.yaml`) and import it directly:

```bash
linguae import lesson.linguae.md
linguae import vocab.linguae-dict.yaml
```
