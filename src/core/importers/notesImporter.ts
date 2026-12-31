import { parse as parseYaml } from 'yaml';
import type { ProposedNoteEntry, ValidationIssue } from '../models';

export interface ParseNotesBatchOptions {
  format?: 'yaml' | 'json' | 'auto';
}

export interface ParseNotesBatchResult {
  ok: boolean;
  notes: ProposedNoteEntry[];
  issues: ValidationIssue[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parse and validate an AI-authored standalone Notes batch file
 * (`.linguae-notes.yaml` or `.linguae-notes.json`).
 */
export function parseNotesBatchFile(
  raw: string,
  options: ParseNotesBatchOptions = {},
): ParseNotesBatchResult {
  const issues: ValidationIssue[] = [];
  const notes: ProposedNoteEntry[] = [];
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();

  if (!normalized) {
    issues.push({
      severity: 'error',
      code: 'EMPTY_FILE',
      message: 'Notes batch file is empty.',
    });
    return { ok: false, notes, issues };
  }

  const fmt = options.format ?? 'auto';
  const effectiveFormat: 'yaml' | 'json' =
    fmt === 'yaml' || fmt === 'json'
      ? fmt
      : normalized.startsWith('{') || normalized.startsWith('[')
        ? 'json'
        : 'yaml';

  let parsed: unknown;
  try {
    parsed = effectiveFormat === 'json' ? JSON.parse(normalized) : parseYaml(normalized);
  } catch (err) {
    issues.push({
      severity: 'error',
      code: effectiveFormat === 'json' ? 'INVALID_JSON' : 'INVALID_YAML',
      message: `Invalid ${effectiveFormat.toUpperCase()}: ${err instanceof Error ? err.message : String(err)}`,
    });
    return { ok: false, notes, issues };
  }

  if (!isPlainObject(parsed)) {
    issues.push({
      severity: 'error',
      code: 'INVALID_BATCH_ROOT',
      message: 'Notes batch must be an object containing a "notes" array.',
    });
    return { ok: false, notes, issues };
  }

  if (!Array.isArray(parsed.notes)) {
    issues.push({
      severity: 'error',
      code: 'INVALID_NOTES_LIST',
      message: 'Notes batch must include a "notes" array.',
    });
    return { ok: false, notes, issues };
  }

  const seen = new Set<string>();
  for (let i = 0; i < parsed.notes.length; i++) {
    const item = parsed.notes[i];
    if (!isPlainObject(item)) {
      issues.push({
        severity: 'error',
        code: 'INVALID_NOTE_ENTRY',
        message: `Note at index ${i} must be an object with "header" and optional "content".`,
      });
      continue;
    }

    if (typeof item.header !== 'string' || item.header.trim().length === 0) {
      issues.push({
        severity: 'error',
        code: 'MISSING_NOTE_HEADER',
        message: `Note at index ${i} must include a non-empty string "header".`,
      });
      continue;
    }

    if (
      item.content !== undefined &&
      item.content !== null &&
      typeof item.content !== 'string'
    ) {
      issues.push({
        severity: 'error',
        code: 'INVALID_NOTE_FIELD',
        message: `Note "${item.header.trim()}" field "content" must be a string.`,
      });
      continue;
    }

    const header = item.header.trim();
    const content = typeof item.content === 'string' ? item.content.trim() : '';
    const dedupeKey = `${header.toLowerCase()}\n---\n${content}`;

    if (seen.has(dedupeKey)) {
      issues.push({
        severity: 'warning',
        code: 'DUPLICATE_IN_BATCH',
        message: `Duplicate note "${header}" in import batch; keeping first occurrence.`,
      });
      continue;
    }
    seen.add(dedupeKey);
    notes.push({ header, content });
  }

  const hasError = issues.some((issue) => issue.severity === 'error');
  return { ok: !hasError, notes, issues };
}
