import { describe, expect, it } from 'vitest';
import {
  escapeLiteralBraces,
  parseBodyMarkup,
  serializeBodyMarkup,
  validateMarkupAgainstAnnotations,
} from '../../src/core';

describe('bodyMarkup parser, serializer, and validator', () => {
  it('parses German separable verb discontiguous spans', () => {
    const input = 'Er {{ging|1}} gestern los und {{fängt|2}} heute {{an|2}}, schneller zu laufen.';
    const result = parseBodyMarkup(input);

    expect(result.errors).toEqual([]);
    expect(result.plainText).toBe('Er ging gestern los und fängt heute an, schneller zu laufen.');
    expect(result.referencedIds).toEqual(['1', '2']);
    expect(result.spanGroups['1']).toHaveLength(1);
    expect(result.spanGroups['2']).toHaveLength(2);
    expect(result.spanGroups['2']?.map((o) => o.surface)).toEqual(['fängt', 'an']);
    expect(serializeBodyMarkup(result.tokens)).toBe(input);
  });

  it('parses French discontiguous negation and multi-word idiom', () => {
    const input = 'Je {{ne|1}} veux {{pas|1}} {{avoir le cafard|2}} ce soir.';
    const result = parseBodyMarkup(input);

    expect(result.errors).toEqual([]);
    expect(result.plainText).toBe('Je ne veux pas avoir le cafard ce soir.');
    expect(result.referencedIds).toEqual(['1', '2']);
    expect(result.spanGroups['1']?.map((o) => o.surface)).toEqual(['ne', 'pas']);
    expect(result.spanGroups['2']?.map((o) => o.surface)).toEqual(['avoir le cafard']);
    expect(serializeBodyMarkup(result.tokens)).toBe(input);
  });

  it('handles escaped literal braces and round-trips cleanly', () => {
    const input = 'Literal \\{{not a span}} and real {{word|w-1}}!';
    const result = parseBodyMarkup(input);

    expect(result.errors).toEqual([]);
    expect(result.plainText).toBe('Literal {{not a span}} and real word!');
    expect(result.referencedIds).toEqual(['w-1']);
    expect(serializeBodyMarkup(result.tokens)).toBe(input);
    expect(escapeLiteralBraces('{{a}}')).toBe('\\{{a}}');
  });

  it('handles plain text with no markers', () => {
    const input = 'Just plain text.\n\nSecond paragraph.';
    const result = parseBodyMarkup(input);

    expect(result.errors).toEqual([]);
    expect(result.tokens).toEqual([
      { type: 'text', value: input, rawStart: 0, rawEnd: input.length },
    ]);
    expect(result.referencedIds).toEqual([]);
    expect(result.plainText).toBe(input);
  });

  it('reports syntax errors with line and column', () => {
    const nested = parseBodyMarkup('Hello {{outer {{inner|1}}|2}}');
    expect(nested.errors.some((e) => e.code === 'NESTED_MARKER')).toBe(true);

    const unclosed = parseBodyMarkup('Line 1\n{{open|1');
    expect(unclosed.errors).toEqual([
      expect.objectContaining({ code: 'UNCLOSED_MARKER', line: 2, column: 1 }),
    ]);

    const missingSep = parseBodyMarkup('Oops {{no-id}}!');
    expect(missingSep.errors).toEqual([
      expect.objectContaining({ code: 'MISSING_SEPARATOR', line: 1, column: 6 }),
    ]);

    const emptySurface = parseBodyMarkup('Bad {{   |1}}!');
    expect(emptySurface.errors).toEqual([
      expect.objectContaining({ code: 'EMPTY_SURFACE', line: 1, column: 5 }),
    ]);

    const badId = parseBodyMarkup('Bad {{word|id with space}}!');
    expect(badId.errors).toEqual([
      expect.objectContaining({ code: 'INVALID_ANNOTATION_ID', line: 1, column: 5 }),
    ]);
  });

  it('cross-checks referenced IDs against defined annotations', () => {
    const issues = validateMarkupAgainstAnnotations(
      'Er {{ging|1}} und {{lief|99}}.',
      ['1', '42'],
    );

    expect(issues).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'MISSING_ANNOTATION_DEFINITION',
        annotationId: '99',
      }),
    );
    expect(issues).toContainEqual(
      expect.objectContaining({
        severity: 'warning',
        code: 'UNUSED_ANNOTATION_DEFINITION',
        annotationId: '42',
      }),
    );
  });

  it('parses, escapes, and validates position-based [^id] note citations with zero plain-text length', () => {
    const input = 'Er {{ging|1}}[^n1] gestern \\[^literal] los.[^n2]';
    const result = parseBodyMarkup(input);

    expect(result.errors).toEqual([]);
    expect(result.plainText).toBe('Er ging gestern [^literal] los.');
    expect(result.referencedIds).toEqual(['1']);
    expect(result.referencedNoteCitationIds).toEqual(['n1', 'n2']);
    expect(serializeBodyMarkup(result.tokens)).toBe(input);

    const issues = validateMarkupAgainstAnnotations(input, ['1'], ['n1', 'n9']);
    expect(issues).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'MISSING_NOTE_CITATION_DEFINITION',
        annotationId: 'n2',
      }),
    );
    expect(issues).toContainEqual(
      expect.objectContaining({
        severity: 'warning',
        code: 'UNUSED_NOTE_CITATION_DEFINITION',
        annotationId: 'n9',
      }),
    );
  });
});
