import { describe, expect, it } from 'vitest';
import {
  parseAnnotatedTextFile,
  parseDictionaryBatchFile,
  parseNotesBatchFile,
} from '../../src/core';

const FIXED_NOW = '2026-12-30T10:00:00.000Z';

const GERMAN_FIXTURE = `---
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
`;

const FRENCH_FIXTURE = `---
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
`;

describe('importers: annotated text (.linguae.md)', () => {
  it('parses the German separable-verb fixture including CRLF line endings', () => {
    const crlf = GERMAN_FIXTURE.replace(/\n/g, '\r\n');
    const result = parseAnnotatedTextFile(crlf, {
      now: FIXED_NOW,
      generateId: () => 'doc-de-1',
    });

    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.document).toEqual({
      schemaVersion: 1,
      id: 'doc-de-1',
      title: 'Der Spaziergang',
      language: 'de',
      tags: ['reading', 'everyday'],
      source: 'AI generated',
      bodyMarkup: 'Er {{ging|1}} gestern los und {{fängt|2}} heute {{an|2}}, schneller zu laufen.',
      annotations: {
        '1': {
          lemma: 'gehen',
          here: 'Präteritum (simple past), 3rd person singular — "he went".',
          createdAt: FIXED_NOW,
          updatedAt: FIXED_NOW,
        },
        '2': {
          lemma: 'anfangen',
          here: 'Separable verb "anfangen" (present tense, 3rd person singular) — "begins".',
          createdAt: FIXED_NOW,
          updatedAt: FIXED_NOW,
        },
      },
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW,
      deletedAt: null,
    });
    expect(result.proposedDictionaryEntries).toEqual([
      {
        headword: 'gehen',
        explanation: 'to go; to walk',
        details: 'Irregular verb: gehen – ging – ist gegangen.',
      },
      {
        headword: 'anfangen',
        explanation: 'to begin; to start',
        details: 'Separable prefix: an-. Past participle: angefangen.',
      },
    ]);
  });

  it('parses the French negation & idiom fixture', () => {
    const result = parseAnnotatedTextFile(FRENCH_FIXTURE, {
      now: FIXED_NOW,
      generateId: () => 'doc-fr-1',
    });

    expect(result.ok).toBe(true);
    expect(result.document?.language).toBe('fr');
    expect(result.document?.annotations['1']?.lemma).toBe('ne ... pas');
    expect(result.document?.annotations['2']?.lemma).toBe('avoir le cafard');
    expect(result.proposedDictionaryEntries).toHaveLength(2);
  });

  it('preserves multi-paragraph blank lines in bodyMarkup', () => {
    const raw = `---
title: Two Paragraphs
language: en
---

First paragraph.

Second paragraph.
`;
    const result = parseAnnotatedTextFile(raw, { now: FIXED_NOW, generateId: () => 'doc-2p' });
    expect(result.ok).toBe(true);
    expect(result.document?.bodyMarkup).toBe('First paragraph.\n\nSecond paragraph.');
  });

  it('supports contextual-only notes without lemma and warns on explanation without lemma', () => {
    const raw = `---
title: Notes
language: en
---

He {{said|1}} {{hi|2}}.

---annotations---
1:
  here: Simple past of "say".
2:
  here: Informal greeting.
  explanation: hello
`;
    const result = parseAnnotatedTextFile(raw, { now: FIXED_NOW, generateId: () => 'doc-warn' });
    expect(result.ok).toBe(true);
    expect(result.proposedDictionaryEntries).toEqual([]);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        severity: 'warning',
        code: 'EXPLANATION_WITHOUT_LEMMA',
        annotationId: '2',
      }),
    );
  });

  it('rejects malformed frontmatter, missing fields, and missing annotation definitions', () => {
    expect(parseAnnotatedTextFile('No frontmatter here').issues[0]?.code).toBe('MISSING_FRONTMATTER');

    const missingTitle = `---
language: de
---
Hallo
`;
    expect(parseAnnotatedTextFile(missingTitle).issues).toContainEqual(
      expect.objectContaining({ severity: 'error', code: 'MISSING_TITLE' }),
    );

    const missingDef = `---
title: Broken
language: de
---
Er {{ging|1}}.
`;
    const res = parseAnnotatedTextFile(missingDef);
    expect(res.ok).toBe(false);
    expect(res.issues).toContainEqual(
      expect.objectContaining({ severity: 'error', code: 'MISSING_ANNOTATION_DEFINITION' }),
    );
  });
});

describe('importers: dictionary batch (.linguae-dict.yaml / .json)', () => {
  it('parses YAML batch and warns on duplicate normalized headwords', () => {
    const yamlBatch = `language: DE
entries:
  - headword: spazieren gehen
    explanation: to go for a walk; to stroll
    details: |
      Separable verb phrase.
  - headword: der Spaziergang
    explanation: walk, stroll
  - headword: Spazieren  Gehen
    explanation: duplicate entry
`;
    const result = parseDictionaryBatchFile(yamlBatch);

    expect(result.ok).toBe(true);
    expect(result.language).toBe('de');
    expect(result.entries).toEqual([
      {
        headword: 'spazieren gehen',
        explanation: 'to go for a walk; to stroll',
        details: 'Separable verb phrase.',
      },
      {
        headword: 'der Spaziergang',
        explanation: 'walk, stroll',
      },
    ]);
    expect(result.issues).toContainEqual(
      expect.objectContaining({ severity: 'warning', code: 'DUPLICATE_IN_BATCH' }),
    );
  });

  it('auto-detects and parses JSON batch', () => {
    const jsonBatch = JSON.stringify({
      language: 'de',
      entries: [
        {
          headword: 'Gift',
          explanation: 'poison',
          details: 'Noun (n.), plural: die Gifte.',
        },
      ],
    });
    const result = parseDictionaryBatchFile(jsonBatch);

    expect(result.ok).toBe(true);
    expect(result.language).toBe('de');
    expect(result.entries).toEqual([
      {
        headword: 'Gift',
        explanation: 'poison',
        details: 'Noun (n.), plural: die Gifte.',
      },
    ]);
  });

  it('rejects empty files and entries missing required fields', () => {
    expect(parseDictionaryBatchFile('   ').ok).toBe(false);

    const invalid = JSON.stringify({
      language: 'fr',
      entries: [{ headword: 'bonjour' }, { explanation: 'hello' }],
    });
    const result = parseDictionaryBatchFile(invalid);
    expect(result.ok).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({ severity: 'error', code: 'MISSING_EXPLANATION' }),
    );
    expect(result.issues).toContainEqual(
      expect.objectContaining({ severity: 'error', code: 'MISSING_HEADWORD' }),
    );
  });
});

describe('importers: Notes (---notes--- and .linguae-notes.yaml / .json)', () => {
  it('parses ---notes--- block in .linguae.md in either order and validates [^id] references', () => {
    const docRaw = `---
title: V2 Demo
language: de
---

Er {{ging|1}}[^n1] los.

---notes---
n1:
  header: V2 Rule
  content: |
    Verb stands second.

---annotations---
1:
  lemma: gehen
  explanation: to go
`;
    const parsed = parseAnnotatedTextFile(docRaw, { now: FIXED_NOW, generateId: () => 't-n' });
    expect(parsed.ok).toBe(true);
    expect(parsed.proposedNotes).toEqual([
      { citationId: 'n1', header: 'V2 Rule', content: 'Verb stands second.' },
    ]);
    expect(parsed.document?.noteCitations?.n1).toBeDefined();

    const missing = parseAnnotatedTextFile(
      `---\ntitle: Missing\nlanguage: de\n---\n\nText[^n9].\n`,
    );
    expect(missing.ok).toBe(false);
    expect(missing.issues).toContainEqual(
      expect.objectContaining({ severity: 'error', code: 'MISSING_NOTE_CITATION_DEFINITION' }),
    );
  });

  it('parses YAML and JSON notes batches and flags duplicates and missing headers', () => {
    const yamlRes = parseNotesBatchFile(`notes:
  - header: Grammar Note
    content: V2 word order.
  - header: grammar note
    content: V2 word order.
`);
    expect(yamlRes.ok).toBe(true);
    expect(yamlRes.notes).toEqual([{ header: 'Grammar Note', content: 'V2 word order.' }]);
    expect(yamlRes.issues).toContainEqual(
      expect.objectContaining({ severity: 'warning', code: 'DUPLICATE_IN_BATCH' }),
    );

    const jsonRes = parseNotesBatchFile(
      JSON.stringify({ notes: [{ header: 'History', content: 'Context.' }, { content: 'No header' }] }),
    );
    expect(jsonRes.ok).toBe(false);
    expect(jsonRes.issues).toContainEqual(
      expect.objectContaining({ severity: 'error', code: 'MISSING_NOTE_HEADER' }),
    );
  });
});
