import { describe, expect, it } from 'vitest';
import { noopLemmatizer, segmentPlainText } from '../../src/core';

describe('tokenizer segmenter and optional lemmatizer hook', () => {
  it('segments empty text to empty array', () => {
    expect(segmentPlainText('', 'en')).toEqual([]);
  });

  it('segments Indo-European text preserving exact offsets', () => {
    const text = 'Er ging gestern, schneller zu laufen!';
    const segments = segmentPlainText(text, 'de');
    const reconstructed = segments.map((s) => s.text).join('');
    const wordLike = segments.filter((s) => s.isWordLike).map((s) => s.text);

    expect(reconstructed).toBe(text);
    expect(wordLike).toEqual(['Er', 'ging', 'gestern', 'schneller', 'zu', 'laufen']);
    for (const seg of segments) {
      expect(text.slice(seg.start, seg.end)).toBe(seg.text);
    }
  });

  it('supports non-ASCII scripts cleanly', () => {
    const text = 'Привет, мир! Bonjour café.';
    const segments = segmentPlainText(text, 'ru');
    const words = segments.filter((s) => s.isWordLike).map((s) => s.text);
    expect(words).toContain('Привет');
    expect(words).toContain('мир');
    expect(words).toContain('café');
  });

  it('exposes noopLemmatizer disabled by default', () => {
    expect(noopLemmatizer.supportsLanguage('de')).toBe(false);
    expect(noopLemmatizer.lemmatize('ging', 'de')).toEqual([]);
  });
});
