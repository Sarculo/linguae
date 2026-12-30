import { describe, expect, it } from 'vitest';
import {
  nextAnnotationId,
  removeAnnotationFromMarkup,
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
});
