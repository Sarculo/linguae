import type { TextAnnotation, TextNoteCitation } from '../models';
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
 * Compute the next unused note citation ID (starting at "n1").
 */
export function nextNoteCitationId(
  noteCitations?: Record<string, TextNoteCitation>,
): string {
  let maxId = 0;
  if (noteCitations) {
    for (const key of Object.keys(noteCitations)) {
      const match = /^n(\d+)$/.exec(key);
      if (match?.[1]) {
        const num = Number.parseInt(match[1], 10);
        if (num > maxId) {
          maxId = num;
        }
      }
    }
  }
  return `n${maxId + 1}`;
}

/**
 * Wrap a plain-text character range [plainStart, plainEnd) in {{surface|annotationId}}.
 * Refuses ranges that overlap existing annotated spans (nested markers are disallowed in v1).
 * Note citations ([^id]) contribute zero plain-text characters and are preserved untouched.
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
    if (token.type === 'noteCitation') {
      nextTokens.push(token);
      continue;
    }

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
          error: 'Selection spans across an annotation boundary.',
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
 * Insert a position-based footnote citation marker `[^citationId]` at `plainOffset`
 * (outside any `{{surface|id}}` span so editing or removing the word leaves the citation intact).
 */
export function insertNoteCitationAtPlainOffset(
  bodyMarkup: string,
  plainOffset: number,
  citationId: string,
): WrapRangeResult {
  if (!/^[A-Za-z0-9_-]+$/.test(citationId)) {
    return { ok: false, error: `Invalid note citation ID "${citationId}".` };
  }
  const parsed = parseBodyMarkup(bodyMarkup);
  if (parsed.errors.length > 0) {
    return { ok: false, error: parsed.errors[0]?.message ?? 'Body markup contains syntax errors.' };
  }
  if (plainOffset < 0 || plainOffset > parsed.plainText.length) {
    return { ok: false, error: 'Citation position exceeds text length.' };
  }

  const nextTokens: MarkupToken[] = [];
  const citationToken: MarkupToken = {
    type: 'noteCitation',
    citationId,
    rawStart: 0,
    rawEnd: 0,
  };

  let cursor = 0;
  let inserted = false;
  let i = 0;

  while (i < parsed.tokens.length) {
    const token = parsed.tokens[i]!;
    if (token.type === 'noteCitation') {
      nextTokens.push(token);
      i++;
      continue;
    }

    const tokenText = token.type === 'text' ? token.value : token.surface;
    const tokenStart = cursor;
    const tokenEnd = cursor + tokenText.length;

    if (!inserted && plainOffset === tokenStart) {
      nextTokens.push(citationToken);
      inserted = true;
    }

    if (!inserted && token.type === 'text' && plainOffset > tokenStart && plainOffset < tokenEnd) {
      const rel = plainOffset - tokenStart;
      const before = token.value.slice(0, rel);
      const after = token.value.slice(rel);
      if (before.length > 0) {
        nextTokens.push({ type: 'text', value: before, rawStart: 0, rawEnd: 0 });
      }
      nextTokens.push(citationToken);
      if (after.length > 0) {
        nextTokens.push({ type: 'text', value: after, rawStart: 0, rawEnd: 0 });
      }
      inserted = true;
      cursor = tokenEnd;
      i++;
      continue;
    }

    nextTokens.push(token);
    cursor = tokenEnd;
    i++;

    if (!inserted && plainOffset === tokenEnd) {
      while (i < parsed.tokens.length && parsed.tokens[i]!.type === 'noteCitation') {
        nextTokens.push(parsed.tokens[i]!);
        i++;
      }
      nextTokens.push(citationToken);
      inserted = true;
    }
  }

  if (!inserted) {
    nextTokens.push(citationToken);
  }

  return { ok: true, bodyMarkup: serializeBodyMarkup(nextTokens) };
}

/**
 * Unwrap every {{surface|annotationId}} occurrence matching annotationId
 * (including discontiguous parts) back into plain text.
 * Position-based note citations remain untouched.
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

/**
 * Remove every `[^citationId]` marker matching citationId from bodyMarkup.
 */
export function removeNoteCitationFromMarkup(bodyMarkup: string, citationId: string): string {
  const parsed = parseBodyMarkup(bodyMarkup);
  const nextTokens = parsed.tokens.filter(
    (token) => !(token.type === 'noteCitation' && token.citationId === citationId),
  );
  return serializeBodyMarkup(nextTokens);
}
