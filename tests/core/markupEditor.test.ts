import { describe, expect, it } from 'vitest';
import {
  insertNoteCitationAtPlainOffset,
  nextAnnotationId,
  nextNoteCitationId,
  removeAnnotationFromMarkup,
  removeNoteCitationFromMarkup,
  wrapPlainTextRangeInMarkup,
} from '../../src/core';

describe('markup editor helpers', () => {
  it('computes the next unused numeric annotation ID', () => {
    expect(nextAnnotationId({})).toBe('1');
    expect(
      nextAnnotationId({
        '1': { createdAt: 't', updatedAt: 't' },
        '7': { createdAt: 't', updatedAt: 't' },
        'custom-a': { createdAt: 't', updatedAt: 't' },
      }),
    ).toBe('8');
  });

  it('wraps a plain word or multi-word phrase cleanly', () => {
    const body = 'Er ging gestern los und kam spät an.';
    const wrapped = wrapPlainTextRangeInMarkup(body, 3, 7, '1');
    expect(wrapped).toEqual({
      ok: true,
      bodyMarkup: 'Er {{ging|1}} gestern los und kam spät an.',
    });

    if (wrapped.ok) {
      const phrase = wrapPlainTextRangeInMarkup(wrapped.bodyMarkup, 16, 23, '2');
      expect(phrase).toEqual({
        ok: true,
        bodyMarkup: 'Er {{ging|1}} gestern {{los und|2}} kam spät an.',
      });
    }
  });

  it('refuses wrapping ranges that overlap existing annotations', () => {
    const body = 'Er {{ging|1}} gestern.';
    const overlap = wrapPlainTextRangeInMarkup(body, 3, 7, '2');
    expect(overlap.ok).toBe(false);

    const partial = wrapPlainTextRangeInMarkup(body, 1, 5, '2');
    expect(partial.ok).toBe(false);
  });

  it('preserves escaped literal braces when wrapping another span', () => {
    const body = 'Literal \\{{x}} and word.';
    // Plain text: "Literal {{x}} and word." -> "word" is [18, 22)
    const wrapped = wrapPlainTextRangeInMarkup(body, 18, 22, '1');
    expect(wrapped).toEqual({
      ok: true,
      bodyMarkup: 'Literal \\{{x}} and {{word|1}}.',
    });
  });

  it('removes all occurrences of a discontiguous annotation', () => {
    const body = 'Er {{fängt|2}} heute {{an|2}}, zu laufen.';
    expect(removeAnnotationFromMarkup(body, '2')).toBe('Er fängt heute an, zu laufen.');
  });

  it('inserts and removes position-based [^id] note citations without breaking spans', () => {
    expect(nextNoteCitationId({})).toBe('n1');
    expect(nextNoteCitationId({ n1: { createdAt: 't', updatedAt: 't' }, n4: { createdAt: 't', updatedAt: 't' } })).toBe('n5');

    const body = 'Er {{ging|1}} gestern los.';
    // After "ging" (plain offset 7) -> placed outside {{ging|1}}
    const afterSpan = insertNoteCitationAtPlainOffset(body, 7, 'n1');
    expect(afterSpan).toEqual({ ok: true, bodyMarkup: 'Er {{ging|1}}[^n1] gestern los.' });

    // Removing the word annotation leaves [^n1] intact
    if (afterSpan.ok) {
      expect(removeAnnotationFromMarkup(afterSpan.bodyMarkup, '1')).toBe('Er ging[^n1] gestern los.');
      // Wrapping "gestern" (plain offset [8, 15)) still works with [^n1] contributing 0 chars
      const wrapped = wrapPlainTextRangeInMarkup(afterSpan.bodyMarkup, 8, 15, '2');
      expect(wrapped).toEqual({ ok: true, bodyMarkup: 'Er {{ging|1}}[^n1] {{gestern|2}} los.' });
      // Removing citation restores original text
      expect(removeNoteCitationFromMarkup(afterSpan.bodyMarkup, 'n1')).toBe(body);
    }

    // After unannotated word "gestern" (plain offset 15)
    const afterPlain = insertNoteCitationAtPlainOffset(body, 15, 'n2');
    expect(afterPlain).toEqual({ ok: true, bodyMarkup: 'Er {{ging|1}} gestern[^n2] los.' });
  });
});
