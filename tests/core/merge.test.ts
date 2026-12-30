import { describe, expect, it } from 'vitest';
import {
  applyDictionaryImport,
  createEmptyDictionaryFile,
  mergeDictionaryFiles,
  resolveLocalConflict,
} from '../../src/core';

describe('safe dictionary import merge (DEC-014)', () => {
  it('auto-adds missing entries and leaves existing identical entries untouched', () => {
    const base = createEmptyDictionaryFile('de', '2026-12-30T09:00:00.000Z');
    const first = applyDictionaryImport(
      base,
      [
        { headword: 'gehen', explanation: 'to go; to walk' },
        { headword: 'anfangen', explanation: 'to begin', details: 'Separable: an-' },
      ],
      { sourceLabel: 'story-1.linguae.md', now: '2026-12-30T10:00:00.000Z' },
    );

    expect(first.summary).toEqual({
      added: 2,
      detailsFilled: 0,
      unchanged: 0,
      conflicts: 0,
      skippedEmpty: 0,
    });
    expect(first.newConflicts).toEqual([]);
    expect(first.dictionary.entries.gehen?.explanation).toBe('to go; to walk');

    // Re-importing with whitespace variation fills empty details without conflict
    const second = applyDictionaryImport(
      first.dictionary,
      [
        {
          headword: 'Gehen',
          explanation: '  to go;\n  to walk  ',
          details: 'Irregular: gehen – ging – ist gegangen.',
        },
        { headword: 'anfangen', explanation: 'to begin' },
      ],
      { sourceLabel: 'story-2.linguae.md', now: '2026-12-30T11:00:00.000Z' },
    );

    expect(second.summary).toEqual({
      added: 0,
      detailsFilled: 1,
      unchanged: 1,
      conflicts: 0,
      skippedEmpty: 0,
    });
    expect(second.newConflicts).toEqual([]);
    expect(second.dictionary.entries.gehen?.details).toBe('Irregular: gehen – ging – ist gegangen.');
    expect(second.dictionary.entries.gehen?.headword).toBe('gehen');
  });

  it('never overwrites differing explanations and emits strictly local-only LocalConflict records', () => {
    const existing = {
      schemaVersion: 1 as const,
      language: 'de',
      updatedAt: '2026-12-30T09:00:00.000Z',
      entries: {
        gift: {
          headword: 'Gift',
          explanation: 'poison',
          details: 'Noun (n.)',
          createdAt: '2026-12-30T09:00:00.000Z',
          updatedAt: '2026-12-30T09:00:00.000Z',
          deletedAt: null,
        },
      },
    };

    const result = applyDictionaryImport(
      existing,
      [
        {
          headword: 'Gift',
          explanation: 'toxin; venom',
          details: 'Plural: die Gifte.',
        },
      ],
      {
        sourceLabel: 'ai-vocab.linguae-dict.yaml',
        now: '2026-12-30T12:00:00.000Z',
        generateConflictId: () => 'conflict-1',
      },
    );

    expect(result.summary.conflicts).toBe(1);
    // Existing dictionary entry MUST remain completely untouched
    expect(result.dictionary.entries.gift?.explanation).toBe('poison');
    expect(result.dictionary.entries.gift?.details).toBe('Noun (n.)');
    expect(result.dictionary.updatedAt).toBe('2026-12-30T09:00:00.000Z');
    // DictionaryFile MUST NEVER embed conflict records
    expect('conflicts' in result.dictionary).toBe(false);
    expect(JSON.stringify(result.dictionary)).not.toContain('toxin; venom');

    expect(result.newConflicts).toEqual([
      {
        id: 'conflict-1',
        language: 'de',
        normalizedHeadword: 'gift',
        displayHeadword: 'Gift',
        existingExplanation: 'poison',
        existingDetails: 'Noun (n.)',
        incomingExplanation: 'toxin; venom',
        incomingDetails: 'Plural: die Gifte.',
        sourceLabel: 'ai-vocab.linguae-dict.yaml',
        detectedAt: '2026-12-30T12:00:00.000Z',
      },
    ]);
  });

  it('revives a tombstoned entry when re-imported with a non-empty explanation', () => {
    const existing = {
      schemaVersion: 1 as const,
      language: 'en',
      updatedAt: '2026-12-30T09:00:00.000Z',
      entries: {
        ephemeral: {
          headword: 'ephemeral',
          explanation: 'old',
          createdAt: '2026-12-30T08:00:00.000Z',
          updatedAt: '2026-12-30T09:00:00.000Z',
          deletedAt: '2026-12-30T09:00:00.000Z',
        },
      },
    };

    const result = applyDictionaryImport(
      existing,
      [{ headword: 'ephemeral', explanation: 'lasting for a very short time' }],
      { sourceLabel: 'batch.json', now: '2026-12-30T10:00:00.000Z' },
    );

    expect(result.summary.added).toBe(1);
    expect(result.newConflicts).toEqual([]);
    expect(result.dictionary.entries.ephemeral?.deletedAt).toBeNull();
    expect(result.dictionary.entries.ephemeral?.explanation).toBe('lasting for a very short time');
  });

  it('supports keep_current, use_incoming, and manual_merge conflict resolutions', () => {
    const base = {
      schemaVersion: 1 as const,
      language: 'de',
      updatedAt: '2026-12-30T09:00:00.000Z',
      entries: {
        gift: {
          headword: 'Gift',
          explanation: 'poison',
          createdAt: '2026-12-30T09:00:00.000Z',
          updatedAt: '2026-12-30T09:00:00.000Z',
          deletedAt: null,
        },
      },
    };
    const conflict = {
      id: 'c1',
      language: 'de',
      normalizedHeadword: 'gift',
      displayHeadword: 'Gift',
      existingExplanation: 'poison',
      incomingExplanation: 'toxin; venom',
      incomingDetails: 'n., die Gifte',
      sourceLabel: 'batch.yaml',
      detectedAt: '2026-12-30T10:00:00.000Z',
    };

    const kept = resolveLocalConflict(base, [conflict], 'c1', { action: 'keep_current' });
    expect(kept.conflicts).toEqual([]);
    expect(kept.dictionary.entries.gift?.explanation).toBe('poison');

    const replaced = resolveLocalConflict(
      base,
      [conflict],
      'c1',
      { action: 'use_incoming' },
      '2026-12-30T11:00:00.000Z',
    );
    expect(replaced.conflicts).toEqual([]);
    expect(replaced.dictionary.entries.gift?.explanation).toBe('toxin; venom');
    expect(replaced.dictionary.entries.gift?.details).toBe('n., die Gifte');
    expect(replaced.dictionary.entries.gift?.updatedAt).toBe('2026-12-30T11:00:00.000Z');

    const merged = resolveLocalConflict(
      base,
      [conflict],
      'c1',
      {
        action: 'manual_merge',
        explanation: 'poison; toxin',
        details: 'Noun (n.), plural: die Gifte',
      },
      '2026-12-30T12:00:00.000Z',
    );
    expect(merged.conflicts).toEqual([]);
    expect(merged.dictionary.entries.gift?.explanation).toBe('poison; toxin');
    expect(merged.dictionary.entries.gift?.details).toBe('Noun (n.), plural: die Gifte');
  });
});

describe('entry-level WebDAV dictionary sync merge (DEC-017)', () => {
  it('merges newer entries and preserves newer tombstones across devices', () => {
    const local = {
      schemaVersion: 1 as const,
      language: 'de',
      updatedAt: '2026-12-30T10:00:00.000Z',
      entries: {
        gehen: {
          headword: 'gehen',
          explanation: 'to go (local newer)',
          createdAt: '2026-12-30T08:00:00.000Z',
          updatedAt: '2026-12-30T10:00:00.000Z',
          deletedAt: null,
        },
        alt: {
          headword: 'alt',
          explanation: 'old',
          createdAt: '2026-12-30T08:00:00.000Z',
          updatedAt: '2026-12-30T08:00:00.000Z',
          deletedAt: null,
        },
        nur_lokal: {
          headword: 'nur lokal',
          explanation: 'only local',
          createdAt: '2026-12-30T09:00:00.000Z',
          updatedAt: '2026-12-30T09:00:00.000Z',
          deletedAt: null,
        },
      },
    };

    const remote = {
      schemaVersion: 1 as const,
      language: 'de',
      updatedAt: '2026-12-30T11:00:00.000Z',
      entries: {
        gehen: {
          headword: 'gehen',
          explanation: 'to go (remote older)',
          createdAt: '2026-12-30T08:00:00.000Z',
          updatedAt: '2026-12-30T09:30:00.000Z',
          deletedAt: null,
        },
        alt: {
          headword: 'alt',
          explanation: 'old',
          createdAt: '2026-12-30T08:00:00.000Z',
          updatedAt: '2026-12-30T11:00:00.000Z',
          deletedAt: '2026-12-30T11:00:00.000Z',
        },
        nur_remote: {
          headword: 'nur remote',
          explanation: 'only remote',
          createdAt: '2026-12-30T10:30:00.000Z',
          updatedAt: '2026-12-30T10:30:00.000Z',
          deletedAt: null,
        },
      },
    };

    const merged = mergeDictionaryFiles(local, remote);
    expect(merged.language).toBe('de');
    expect(merged.updatedAt).toBe('2026-12-30T11:00:00.000Z');
    expect(merged.entries.gehen?.explanation).toBe('to go (local newer)');
    expect(merged.entries.alt?.deletedAt).toBe('2026-12-30T11:00:00.000Z');
    expect(merged.entries.nur_lokal?.explanation).toBe('only local');
    expect(merged.entries.nur_remote?.explanation).toBe('only remote');
  });

  it('refuses to merge different languages', () => {
    const de = createEmptyDictionaryFile('de', '2026-12-30T09:00:00.000Z');
    const fr = createEmptyDictionaryFile('fr', '2026-12-30T09:00:00.000Z');
    expect(() => mergeDictionaryFiles(de, fr)).toThrow(/different languages/i);
  });
});
