import type { LanguageCode } from '../models';

export interface WordSegment {
  text: string;
  start: number;
  end: number;
  isWordLike: boolean;
}

const WORD_REGEX = /[\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*/gu;

function getSegmenter(language: LanguageCode): Intl.Segmenter | null {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') {
    return null;
  }
  try {
    return new Intl.Segmenter(language || 'und', { granularity: 'word' });
  } catch {
    try {
      return new Intl.Segmenter('und', { granularity: 'word' });
    } catch {
      return null;
    }
  }
}

/**
 * Script-general plain-text segmentation (DEC-019).
 * Uses Intl.Segmenter when available with a Unicode property regex fallback.
 */
export function segmentPlainText(text: string, language: LanguageCode): WordSegment[] {
  if (text.length === 0) {
    return [];
  }

  const segmenter = getSegmenter(language);
  if (segmenter) {
    const segments: WordSegment[] = [];
    for (const part of segmenter.segment(text)) {
      segments.push({
        text: part.segment,
        start: part.index,
        end: part.index + part.segment.length,
        isWordLike: Boolean(part.isWordLike),
      });
    }
    return segments;
  }

  const segments: WordSegment[] = [];
  let lastIndex = 0;
  WORD_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null = WORD_REGEX.exec(text);
  while (match !== null) {
    if (match.index > lastIndex) {
      segments.push({
        text: text.slice(lastIndex, match.index),
        start: lastIndex,
        end: match.index,
        isWordLike: false,
      });
    }
    segments.push({
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
      isWordLike: true,
    });
    lastIndex = match.index + match[0].length;
    match = WORD_REGEX.exec(text);
  }

  if (lastIndex < text.length) {
    segments.push({
      text: text.slice(lastIndex),
      start: lastIndex,
      end: text.length,
      isWordLike: false,
    });
  }

  return segments;
}
