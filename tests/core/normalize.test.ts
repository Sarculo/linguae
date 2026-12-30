import { describe, expect, it } from 'vitest';
import {
  normalizeExplanationForComparison,
  normalizeHeadwordDisplay,
  normalizeHeadwordKey,
  normalizeLanguageCode,
} from '../../src/core';

describe('dictionary normalization', () => {
  it('normalizes language codes to trimmed lowercase', () => {
    expect(normalizeLanguageCode(' DE ')).toBe('de');
    expect(normalizeLanguageCode('Fr-CA')).toBe('fr-ca');
  });

  it('normalizes display headwords with trim, collapsed spaces, and NFC', () => {
    const decomposed = 'e\u0301tudier'; // NFD
    expect(normalizeHeadwordDisplay(`  ${decomposed}   vite  `)).toBe('étudier vite');
    expect(normalizeHeadwordDisplay('  der   Spaziergang ')).toBe('der Spaziergang');
    expect(normalizeHeadwordDisplay('Gift')).toBe('Gift');
  });

  it('normalizes lookup keys case-insensitively with language awareness', () => {
    expect(normalizeHeadwordKey('Gift', 'de')).toBe('gift');
    expect(normalizeHeadwordKey('auf  die\tNerven gehen', 'de')).toBe('auf die nerven gehen');
    expect(normalizeHeadwordKey('İstanbul', 'tr')).toBe('istanbul');
  });

  it('handles invalid locale codes gracefully', () => {
    expect(normalizeHeadwordKey('Bonjour', 'not_a_valid_locale_12345')).toBe('bonjour');
  });

  it('normalizes explanations for conflict comparison', () => {
    expect(normalizeExplanationForComparison('  to go;\r\n  to walk  ')).toBe('to go; to walk');
    expect(normalizeExplanationForComparison('e\u0302tre')).toBe('être');
  });
});
