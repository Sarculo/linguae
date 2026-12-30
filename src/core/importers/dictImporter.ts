import { parse as parseYaml } from 'yaml';
import {
  normalizeHeadwordDisplay,
  normalizeHeadwordKey,
  normalizeLanguageCode,
} from '../dictionary';
import type { LanguageCode, ProposedDictionaryEntry, ValidationIssue } from '../models';

export interface ParseDictionaryBatchOptions {
  format?: 'yaml' | 'json' | 'auto';
}

export interface ParseDictionaryBatchResult {
  ok: boolean;
  language?: LanguageCode;
  entries: ProposedDictionaryEntry[];
  issues: ValidationIssue[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function trimOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Parse and validate an AI-authored Personal Dictionary batch file
 * (`.linguae-dict.yaml` or `.linguae-dict.json`, DEC-013).
 */
export function parseDictionaryBatchFile(
  raw: string,
  options: ParseDictionaryBatchOptions = {},
): ParseDictionaryBatchResult {
  const issues: ValidationIssue[] = [];
  const entries: ProposedDictionaryEntry[] = [];
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();

  if (normalized.length === 0) {
    issues.push({
      severity: 'error',
      code: 'EMPTY_FILE',
      message: 'Dictionary batch file is empty.',
    });
    return { ok: false, entries, issues };
  }

  const format =
    options.format === 'yaml' || options.format === 'json'
      ? options.format
      : normalized.startsWith('{') || normalized.startsWith('[')
        ? 'json'
        : 'yaml';

  let parsed: unknown;
  try {
    parsed = format === 'json' ? JSON.parse(normalized) : parseYaml(normalized);
  } catch (err) {
    issues.push({
      severity: 'error',
      code: format === 'json' ? 'INVALID_JSON' : 'INVALID_YAML',
      message: `Invalid ${format.toUpperCase()}: ${err instanceof Error ? err.message : String(err)}`,
    });
    return { ok: false, entries, issues };
  }

  if (!isPlainObject(parsed)) {
    issues.push({
      severity: 'error',
      code: 'INVALID_BATCH_ROOT',
      message: 'Dictionary batch must be an object with "language" and "entries".',
    });
    return { ok: false, entries, issues };
  }

  const rawLanguage = trimOptionalString(parsed.language);
  const language = rawLanguage ? normalizeLanguageCode(rawLanguage) : undefined;
  if (!language) {
    issues.push({
      severity: 'error',
      code: 'MISSING_LANGUAGE',
      message: 'Dictionary batch must include a non-empty string "language".',
    });
  }

  if (!Array.isArray(parsed.entries)) {
    issues.push({
      severity: 'error',
      code: 'INVALID_ENTRIES',
      message: 'Dictionary batch must include an "entries" array.',
    });
    return { ok: false, language, entries, issues };
  }

  const seenKeys = new Set<string>();

  for (let idx = 0; idx < parsed.entries.length; idx++) {
    const item = parsed.entries[idx];
    if (!isPlainObject(item)) {
      issues.push({
        severity: 'error',
        code: 'INVALID_ENTRY',
        message: `Entry at index ${idx} must be an object.`,
      });
      continue;
    }

    const rawHeadword = trimOptionalString(item.headword);
    if (!rawHeadword) {
      issues.push({
        severity: 'error',
        code: 'MISSING_HEADWORD',
        message: `Entry at index ${idx} is missing a non-empty string "headword".`,
      });
      continue;
    }

    const explanation = trimOptionalString(item.explanation);
    if (!explanation) {
      issues.push({
        severity: 'error',
        code: 'MISSING_EXPLANATION',
        message: `Entry "${rawHeadword}" (index ${idx}) is missing a non-empty string "explanation".`,
        headword: rawHeadword,
      });
      continue;
    }

    if (item.details !== undefined && item.details !== null && typeof item.details !== 'string') {
      issues.push({
        severity: 'error',
        code: 'INVALID_DETAILS',
        message: `Entry "${rawHeadword}" (index ${idx}) field "details" must be a string.`,
        headword: rawHeadword,
      });
      continue;
    }

    const details = trimOptionalString(item.details);
    const displayHeadword = normalizeHeadwordDisplay(rawHeadword);
    const key = normalizeHeadwordKey(displayHeadword, language);

    if (seenKeys.has(key)) {
      issues.push({
        severity: 'warning',
        code: 'DUPLICATE_IN_BATCH',
        message: `Duplicate headword "${displayHeadword}" in import batch; keeping first occurrence.`,
        headword: displayHeadword,
      });
      continue;
    }

    seenKeys.add(key);
    const entry: ProposedDictionaryEntry = {
      headword: displayHeadword,
      explanation,
    };
    if (details) {
      entry.details = details;
    }
    entries.push(entry);
  }

  const hasError = issues.some((issue) => issue.severity === 'error');
  return {
    ok: !hasError && Boolean(language),
    language,
    entries,
    issues,
  };
}
