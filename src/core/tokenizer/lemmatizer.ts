import type { LanguageCode } from '../models';

/**
 * Optional lightweight lemmatizer hook (DEC-018).
 * Core workflows rely on explicit annotation and manual headword picking;
 * lightweight per-language tables may plug in later without altering core models.
 */
export interface Lemmatizer {
  supportsLanguage(language: LanguageCode): boolean;
  lemmatize(term: string, language: LanguageCode): string[];
}

export const noopLemmatizer: Lemmatizer = {
  supportsLanguage: () => false,
  lemmatize: () => [],
};
