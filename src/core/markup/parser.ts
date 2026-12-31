import type { ValidationIssue } from '../models';

export interface TextToken {
  type: 'text';
  value: string;
  rawStart: number;
  rawEnd: number;
}

export interface SpanToken {
  type: 'span';
  surface: string;
  annotationId: string;
  rawStart: number;
  rawEnd: number;
}

export interface NoteCitationToken {
  type: 'noteCitation';
  citationId: string;
  rawStart: number;
  rawEnd: number;
}

export type MarkupToken = TextToken | SpanToken | NoteCitationToken;

export interface SpanOccurrence {
  tokenIndex: number;
  surface: string;
  rawStart: number;
  rawEnd: number;
}

export interface ParseMarkupResult {
  tokens: MarkupToken[];
  plainText: string;
  referencedIds: string[];
  referencedNoteCitationIds: string[];
  spanGroups: Record<string, SpanOccurrence[]>;
  errors: ValidationIssue[];
}

const VALID_ANNOTATION_ID = /^[A-Za-z0-9_-]+$/;

function getLineAndColumn(source: string, index: number): { line: number; column: number } {
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < index && i < source.length; i++) {
    if (source.charCodeAt(i) === 10) {
      line++;
      lastNewline = i;
    }
  }
  return { line, column: index - lastNewline };
}

function appendTextToken(tokens: MarkupToken[], value: string, rawStart: number, rawEnd: number): void {
  if (value.length === 0) {
    return;
  }
  const prev = tokens[tokens.length - 1];
  if (prev && prev.type === 'text') {
    prev.value += value;
    prev.rawEnd = rawEnd;
  } else {
    tokens.push({ type: 'text', value, rawStart, rawEnd });
  }
}

/**
 * Single-pass parser for canonical {{surface|id}} bodyMarkup (DEC-012).
 * Supports escaped literal `\{{` and repeated IDs for discontiguous phrases.
 */
export function parseBodyMarkup(bodyMarkup: string): ParseMarkupResult {
  const tokens: MarkupToken[] = [];
  const referencedIds: string[] = [];
  const referencedSet = new Set<string>();
  const referencedNoteCitationIds: string[] = [];
  const referencedNoteSet = new Set<string>();
  const spanGroups: Record<string, SpanOccurrence[]> = {};
  const errors: ValidationIssue[] = [];
  let plainText = '';

  let i = 0;
  const len = bodyMarkup.length;

  while (i < len) {
    // Escaped literal `{{`
    if (bodyMarkup.startsWith('\\{{', i)) {
      appendTextToken(tokens, '{{', i, i + 3);
      plainText += '{{';
      i += 3;
      continue;
    }

    // Escaped literal `[^`
    if (bodyMarkup.startsWith('\\[^', i)) {
      appendTextToken(tokens, '[^', i, i + 3);
      plainText += '[^';
      i += 3;
      continue;
    }

    // Note citation marker `[^id]`
    if (bodyMarkup.startsWith('[^', i)) {
      const markerStart = i;
      const closeIndex = bodyMarkup.indexOf(']', i + 2);
      if (closeIndex === -1) {
        const pos = getLineAndColumn(bodyMarkup, markerStart);
        errors.push({
          severity: 'error',
          code: 'UNCLOSED_NOTE_CITATION',
          message: 'Unclosed [^ note citation marker; expected closing ].',
          line: pos.line,
          column: pos.column,
        });
        const rest = bodyMarkup.slice(markerStart);
        appendTextToken(tokens, rest, markerStart, len);
        plainText += rest;
        break;
      }

      const citationId = bodyMarkup.slice(markerStart + 2, closeIndex).trim();
      const markerEnd = closeIndex + 1;
      if (!VALID_ANNOTATION_ID.test(citationId)) {
        const pos = getLineAndColumn(bodyMarkup, markerStart);
        errors.push({
          severity: 'error',
          code: 'INVALID_NOTE_CITATION_ID',
          message: `Invalid note citation ID "${citationId}". Use only ASCII letters, digits, "_", or "-".`,
          line: pos.line,
          column: pos.column,
          annotationId: citationId || undefined,
        });
        const rawMarker = bodyMarkup.slice(markerStart, markerEnd);
        appendTextToken(tokens, rawMarker, markerStart, markerEnd);
        plainText += rawMarker;
        i = markerEnd;
        continue;
      }

      tokens.push({
        type: 'noteCitation',
        citationId,
        rawStart: markerStart,
        rawEnd: markerEnd,
      });
      if (!referencedNoteSet.has(citationId)) {
        referencedNoteSet.add(citationId);
        referencedNoteCitationIds.push(citationId);
      }
      i = markerEnd;
      continue;
    }

    // Start of span marker `{{`
    if (bodyMarkup.startsWith('{{', i)) {
      const markerStart = i;
      let cursor = i + 2;
      let closeIndex = -1;
      let nestedIndex = -1;

      while (cursor < len) {
        if (bodyMarkup.startsWith('\\{{', cursor)) {
          cursor += 3;
          continue;
        }
        if (bodyMarkup.startsWith('{{', cursor)) {
          nestedIndex = cursor;
          break;
        }
        if (bodyMarkup.startsWith('}}', cursor)) {
          closeIndex = cursor;
          break;
        }
        cursor++;
      }

      if (nestedIndex !== -1) {
        const pos = getLineAndColumn(bodyMarkup, nestedIndex);
        errors.push({
          severity: 'error',
          code: 'NESTED_MARKER',
          message: 'Nested {{...}} markers are not supported.',
          line: pos.line,
          column: pos.column,
        });
        const badChunk = bodyMarkup.slice(markerStart, nestedIndex);
        appendTextToken(tokens, badChunk, markerStart, nestedIndex);
        plainText += badChunk;
        i = nestedIndex;
        continue;
      }

      if (closeIndex === -1) {
        const pos = getLineAndColumn(bodyMarkup, markerStart);
        errors.push({
          severity: 'error',
          code: 'UNCLOSED_MARKER',
          message: 'Unclosed {{ marker; expected closing }}.',
          line: pos.line,
          column: pos.column,
        });
        const rest = bodyMarkup.slice(markerStart);
        appendTextToken(tokens, rest, markerStart, len);
        plainText += rest;
        break;
      }

      const rawInner = bodyMarkup.slice(markerStart + 2, closeIndex);
      const markerEnd = closeIndex + 2;
      const sepIndex = rawInner.lastIndexOf('|');

      if (sepIndex === -1) {
        const pos = getLineAndColumn(bodyMarkup, markerStart);
        errors.push({
          severity: 'error',
          code: 'MISSING_SEPARATOR',
          message: 'Annotation marker is missing "|" separator between surface text and ID.',
          line: pos.line,
          column: pos.column,
        });
        const rawMarker = bodyMarkup.slice(markerStart, markerEnd);
        appendTextToken(tokens, rawMarker, markerStart, markerEnd);
        plainText += rawMarker;
        i = markerEnd;
        continue;
      }

      const surface = rawInner.slice(0, sepIndex).replace(/\\{{/g, '{{');
      const annotationId = rawInner.slice(sepIndex + 1).trim();

      if (surface.trim().length === 0) {
        const pos = getLineAndColumn(bodyMarkup, markerStart);
        errors.push({
          severity: 'error',
          code: 'EMPTY_SURFACE',
          message: 'Annotation marker surface text must not be empty.',
          line: pos.line,
          column: pos.column,
          annotationId: annotationId || undefined,
        });
        i = markerEnd;
        continue;
      }

      if (!VALID_ANNOTATION_ID.test(annotationId)) {
        const pos = getLineAndColumn(bodyMarkup, markerStart);
        errors.push({
          severity: 'error',
          code: 'INVALID_ANNOTATION_ID',
          message: `Invalid annotation ID "${annotationId}". Use only ASCII letters, digits, "_", or "-".`,
          line: pos.line,
          column: pos.column,
          annotationId: annotationId || undefined,
        });
        appendTextToken(tokens, surface, markerStart, markerEnd);
        plainText += surface;
        i = markerEnd;
        continue;
      }

      const tokenIndex = tokens.length;
      tokens.push({
        type: 'span',
        surface,
        annotationId,
        rawStart: markerStart,
        rawEnd: markerEnd,
      });
      plainText += surface;

      if (!referencedSet.has(annotationId)) {
        referencedSet.add(annotationId);
        referencedIds.push(annotationId);
      }

      const group = spanGroups[annotationId];
      const occurrence: SpanOccurrence = {
        tokenIndex,
        surface,
        rawStart: markerStart,
        rawEnd: markerEnd,
      };
      if (group) {
        group.push(occurrence);
      } else {
        spanGroups[annotationId] = [occurrence];
      }

      i = markerEnd;
      continue;
    }

    // Consume plain text until next `{{`, `\{{`, `[^`, or `\[^`
    const nextEscaped = bodyMarkup.indexOf('\\{{', i);
    const nextMarker = bodyMarkup.indexOf('{{', i);
    const nextEscapedNote = bodyMarkup.indexOf('\\[^', i);
    const nextNote = bodyMarkup.indexOf('[^', i);
    let nextSpecial = len;
    for (const candidate of [nextEscaped, nextMarker, nextEscapedNote, nextNote]) {
      if (candidate !== -1 && candidate < nextSpecial) {
        nextSpecial = candidate;
      }
    }

    const chunk = bodyMarkup.slice(i, nextSpecial);
    appendTextToken(tokens, chunk, i, nextSpecial);
    plainText += chunk;
    i = nextSpecial;
  }

  return { tokens, plainText, referencedIds, referencedNoteCitationIds, spanGroups, errors };
}
