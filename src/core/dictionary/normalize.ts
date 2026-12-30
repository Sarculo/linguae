import type { LanguageCode } from '../models';

/** Trim and lowercase a language code (e.g. " DE " -> "de"). */
export function normalizeLanguageCode(code: string): LanguageCode {
  return code.trim().toLocaleLowerCase('en');
}

/**
 * Normalize a headword for display: trim, collapse internal whitespace, apply Unicode NFC.
 * Preserves original casing (e.g., German noun "Gift").
 */
export function normalizeHeadwordDisplay(headword: string): string {
  return headword.normalize('NFC').trim().replace(/\s+/g, ' ');
}

/**
 * Normalize a headword for dictionary key lookup.
 * Uses display normalization followed by language-aware lowercasing.
 */
export function normalizeHeadwordKey(headword: string, language?: LanguageCode): string {
  const display = normalizeHeadwordDisplay(headword);
  const locale = language ? normalizeLanguageCode(language) : 'und';
  try {
    return display.toLocaleLowerCase(locale || 'und');
  } catch {
    return display.toLowerCase();
  }
}

/**
 * Normalize an explanation string solely for conflict equality comparison.
 * Trims, normalizes CRLF to LF, collapses whitespace, and applies NFC.
 */
export function normalizeExplanationForComparison(text: string): string {
  return text.replace(/\r\n/g, '\n').normalize('NFC').trim().replace(/\s+/g, ' ');
}
