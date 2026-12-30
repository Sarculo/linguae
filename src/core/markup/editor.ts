import type { TextAnnotation } from '../models';
import { parseBodyMarkup } from './parser';
import { serializeBodyMarkup } from './serializer';
import type { MarkupToken } from './parser';

export type WrapRangeResult =
  | { ok: true; bodyMarkup: string }
  | { ok: false; error: string };

/**
 * Compute the next unused numeric annotation ID (starting at "1").
 */
export function nextAnnotationId(annotations: Record<string, TextAnnotation>): string {
  let maxId = 0;
  for (const key of Object.keys(annotations)) {
    if (/^\d+$/.test(key)) {
      const num = Number.parseInt(key, 10);
      if (num > maxId) {
        maxId = num;
      }
    }
  }
  return String(maxId + 1);
}

/**
 * Wrap a plain-text character range [plainStart, plainEnd) in {{surface|annotationId}}.
 * Refuses ranges that overlap existing annotated spans (nested markers are disallowed in v1).
 */
export function wrapPlainTextRangeInMarkup(
  bodyMarkup: string,
  plainStart: number,
  plainEnd: number,
  annotationId: string,
): WrapRangeResult {
  if (!/^[A-Za-z0-9_-]+$/.test(annotationId)) {
    return { ok: false, error: `Invalid annotation ID "${annotationId}".` };
  }
  if (plainStart < 0 || plainEnd <= plainStart) {
    return { ok: false, error: 'Selected range must be non-empty.' };
  }

  const parsed = parseBodyMarkup(bodyMarkup);
  if (parsed.errors.length > 0) {
    return { ok: false, error: parsed.errors[0]?.message ?? 'Body markup contains syntax errors.' };
  }

  if (plainEnd > parsed.plainText.length) {
    return { ok: false, error: 'Selected range exceeds text length.' };
  }

  const nextTokens: MarkupToken[] = [];
  let cursor = 0;
  let wrapped = false;

  for (const token of parsed.tokens) {
    const tokenText = token.type === 'text' ? token.value : token.surface;
    const tokenStart = cursor;
    const tokenEnd = cursor + tokenText.length;

    if (!wrapped && plainStart < tokenEnd && plainEnd > tokenStart) {
      if (token.type === 'span') {
        return {
          ok: false,
          error: 'Selection overlaps an existing annotation. Edit or remove that annotation first.',
        };
      }
      if (plainStart < tokenStart || plainEnd > tokenEnd) {
        return {
          ok: false,
          error: 'Selection spans across an existing annotation boundary.',
        };
      }

      const relStart = plainStart - tokenStart;
      const relEnd = plainEnd - tokenStart;
      const before = token.value.slice(0, relStart);
      const surface = token.value.slice(relStart, relEnd);
      const after = token.value.slice(relEnd);

      if (surface.trim().length === 0) {
        return { ok: false, error: 'Selected text cannot be only whitespace.' };
      }

      if (before.length > 0) {
        nextTokens.push({ type: 'text', value: before, rawStart: 0, rawEnd: 0 });
      }
      nextTokens.push({ type: 'span', surface, annotationId, rawStart: 0, rawEnd: 0 });
      if (after.length > 0) {
        nextTokens.push({ type: 'text', value: after, rawStart: 0, rawEnd: 0 });
      }
      wrapped = true;
    } else {
      nextTokens.push(token);
    }

    cursor = tokenEnd;
  }

  if (!wrapped) {
    return { ok: false, error: 'Could not locate selected range in text.' };
  }

  return { ok: true, bodyMarkup: serializeBodyMarkup(nextTokens) };
}

/**
 * Unwrap every {{surface|annotationId}} occurrence matching annotationId
 * (including discontiguous parts) back into plain text.
 */
export function removeAnnotationFromMarkup(bodyMarkup: string, annotationId: string): string {
  const parsed = parseBodyMarkup(bodyMarkup);
  const nextTokens: MarkupToken[] = parsed.tokens.map((token) => {
    if (token.type === 'span' && token.annotationId === annotationId) {
      return { type: 'text', value: token.surface, rawStart: token.rawStart, rawEnd: token.rawEnd };
    }
    return token;
  });
  return serializeBodyMarkup(nextTokens);
}
