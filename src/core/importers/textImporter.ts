import { parse as parseYaml } from 'yaml';
import {
  normalizeHeadwordDisplay,
  normalizeHeadwordKey,
  normalizeLanguageCode,
} from '../dictionary';
import { parseBodyMarkup, validateMarkupAgainstAnnotations } from '../markup';
import type {
  ProposedDictionaryEntry,
  TextAnnotation,
  TextDocument,
  ValidationIssue,
} from '../models';

export interface ParseAnnotatedTextOptions {
  now?: string;
  generateId?: () => string;
}

export interface ParseAnnotatedTextResult {
  ok: boolean;
  document?: TextDocument;
  proposedDictionaryEntries: ProposedDictionaryEntry[];
  issues: ValidationIssue[];
}

function defaultUuid(): string {
  return crypto.randomUUID();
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

function extractFrontmatter(normalized: string): {
  frontmatterYaml?: string;
  rest?: string;
  error?: ValidationIssue;
} {
  if (!normalized.startsWith('---\n')) {
    return {
      error: {
        severity: 'error',
        code: 'MISSING_FRONTMATTER',
        message: 'Annotated text must start with YAML frontmatter delimited by "---".',
        line: 1,
        column: 1,
      },
    };
  }

  const lines = normalized.split('\n');
  let endLine = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i]?.trim() === '---') {
      endLine = i;
      break;
    }
  }

  if (endLine === -1) {
    return {
      error: {
        severity: 'error',
        code: 'UNCLOSED_FRONTMATTER',
        message: 'Frontmatter opening "---" has no closing "---" line.',
        line: 1,
        column: 1,
      },
    };
  }

  return {
    frontmatterYaml: lines.slice(1, endLine).join('\n'),
    rest: lines.slice(endLine + 1).join('\n'),
  };
}

function stripWrapperBlankLines(text: string): string {
  return text.replace(/^\n+/, '').replace(/\n+$/, '');
}

/**
 * Parse and validate an AI-authored `.linguae.md` annotated text file.
 * Uses `{{surface|id}}` body markup and `---annotations---` YAML block (DEC-012).
 */
export function parseAnnotatedTextFile(
  raw: string,
  options: ParseAnnotatedTextOptions = {},
): ParseAnnotatedTextResult {
  const issues: ValidationIssue[] = [];
  const proposedDictionaryEntries: ProposedDictionaryEntry[] = [];
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const fm = extractFrontmatter(normalized);
  if (fm.error || fm.frontmatterYaml === undefined || fm.rest === undefined) {
    if (fm.error) {
      issues.push(fm.error);
    }
    return { ok: false, proposedDictionaryEntries, issues };
  }

  let frontmatterData: unknown;
  try {
    frontmatterData = parseYaml(fm.frontmatterYaml);
  } catch (err) {
    issues.push({
      severity: 'error',
      code: 'INVALID_FRONTMATTER_YAML',
      message: `Invalid frontmatter YAML: ${err instanceof Error ? err.message : String(err)}`,
      line: 2,
    });
    return { ok: false, proposedDictionaryEntries, issues };
  }

  if (!isPlainObject(frontmatterData)) {
    issues.push({
      severity: 'error',
      code: 'INVALID_FRONTMATTER',
      message: 'Frontmatter must be a YAML mapping containing at least "title" and "language".',
      line: 2,
    });
    return { ok: false, proposedDictionaryEntries, issues };
  }

  const title = trimOptionalString(frontmatterData.title);
  if (!title) {
    issues.push({
      severity: 'error',
      code: 'MISSING_TITLE',
      message: 'Frontmatter must include a non-empty string "title".',
    });
  }

  const rawLanguage = trimOptionalString(frontmatterData.language);
  const language = rawLanguage ? normalizeLanguageCode(rawLanguage) : undefined;
  if (!language) {
    issues.push({
      severity: 'error',
      code: 'MISSING_LANGUAGE',
      message: 'Frontmatter must include a non-empty string "language".',
    });
  }

  let tags: string[] | undefined;
  if (frontmatterData.tags !== undefined) {
    if (Array.isArray(frontmatterData.tags)) {
      const cleaned = frontmatterData.tags
        .map((t) => (typeof t === 'string' ? t.trim() : ''))
        .filter((t) => t.length > 0);
      if (cleaned.length > 0) {
        tags = cleaned;
      }
      if (frontmatterData.tags.some((t) => typeof t !== 'string')) {
        issues.push({
          severity: 'warning',
          code: 'INVALID_TAG_ITEM',
          message: 'Non-string items in frontmatter "tags" were ignored.',
        });
      }
    } else {
      issues.push({
        severity: 'warning',
        code: 'INVALID_TAGS',
        message: 'Frontmatter "tags" should be an array of strings; ignoring.',
      });
    }
  }

  const source = trimOptionalString(frontmatterData.source);

  // Split body and optional ---annotations--- block
  const restLines = fm.rest.split('\n');
  let delimiterIndex = -1;
  for (let i = 0; i < restLines.length; i++) {
    if (restLines[i]?.trim() === '---annotations---') {
      delimiterIndex = i;
      break;
    }
  }

  const bodyMarkup =
    delimiterIndex === -1
      ? stripWrapperBlankLines(fm.rest)
      : stripWrapperBlankLines(restLines.slice(0, delimiterIndex).join('\n'));
  const annotationsYaml =
    delimiterIndex === -1 ? '' : restLines.slice(delimiterIndex + 1).join('\n').trim();

  const now = options.now ?? new Date().toISOString();
  const annotations: Record<string, TextAnnotation> = {};
  const parsedKeys: string[] = [];

  if (annotationsYaml.length > 0) {
    let rawAnnotations: unknown;
    try {
      rawAnnotations = parseYaml(annotationsYaml);
    } catch (err) {
      issues.push({
        severity: 'error',
        code: 'INVALID_ANNOTATIONS_YAML',
        message: `Invalid annotations YAML: ${err instanceof Error ? err.message : String(err)}`,
      });
      return { ok: false, proposedDictionaryEntries, issues };
    }

    if (rawAnnotations !== null && rawAnnotations !== undefined) {
      if (!isPlainObject(rawAnnotations)) {
        issues.push({
          severity: 'error',
          code: 'INVALID_ANNOTATIONS_BLOCK',
          message: 'The ---annotations--- block must be a YAML mapping keyed by annotation ID.',
        });
        return { ok: false, proposedDictionaryEntries, issues };
      }

      for (const [rawKey, rawValue] of Object.entries(rawAnnotations)) {
        const id = String(rawKey).trim();
        parsedKeys.push(id);

        if (!isPlainObject(rawValue)) {
          issues.push({
            severity: 'error',
            code: 'INVALID_ANNOTATION_ENTRY',
            message: `Annotation "${id}" must be a YAML mapping.`,
            annotationId: id,
          });
          continue;
        }

        const rawLemma = trimOptionalString(rawValue.lemma);
        const here = trimOptionalString(rawValue.here);
        const explanation = trimOptionalString(rawValue.explanation);
        const details = trimOptionalString(rawValue.details);

        if (rawValue.lemma !== undefined && rawValue.lemma !== null && typeof rawValue.lemma !== 'string') {
          issues.push({
            severity: 'error',
            code: 'INVALID_ANNOTATION_FIELD',
            message: `Annotation "${id}" field "lemma" must be a string.`,
            annotationId: id,
          });
        }
        if (rawValue.here !== undefined && rawValue.here !== null && typeof rawValue.here !== 'string') {
          issues.push({
            severity: 'error',
            code: 'INVALID_ANNOTATION_FIELD',
            message: `Annotation "${id}" field "here" must be a string.`,
            annotationId: id,
          });
        }
        if (
          rawValue.explanation !== undefined &&
          rawValue.explanation !== null &&
          typeof rawValue.explanation !== 'string'
        ) {
          issues.push({
            severity: 'error',
            code: 'INVALID_ANNOTATION_FIELD',
            message: `Annotation "${id}" field "explanation" must be a string.`,
            annotationId: id,
          });
        }
        if (
          rawValue.details !== undefined &&
          rawValue.details !== null &&
          typeof rawValue.details !== 'string'
        ) {
          issues.push({
            severity: 'error',
            code: 'INVALID_ANNOTATION_FIELD',
            message: `Annotation "${id}" field "details" must be a string.`,
            annotationId: id,
          });
        }

        if (explanation && !rawLemma) {
          issues.push({
            severity: 'warning',
            code: 'EXPLANATION_WITHOUT_LEMMA',
            message: `Annotation "${id}" specifies "explanation" without "lemma". Provide a "lemma" or move this note into "here".`,
            annotationId: id,
          });
        }

        const normalizedLemma =
          rawLemma && language ? normalizeHeadwordKey(rawLemma, language) : undefined;

        const annotation: TextAnnotation = {
          createdAt: now,
          updatedAt: now,
        };
        if (normalizedLemma) {
          annotation.lemma = normalizedLemma;
        }
        if (here) {
          annotation.here = here;
        }
        annotations[id] = annotation;

        if (rawLemma && (explanation || details)) {
          const proposal: ProposedDictionaryEntry = {
            headword: normalizeHeadwordDisplay(rawLemma),
          };
          if (explanation) {
            proposal.explanation = explanation;
          }
          if (details) {
            proposal.details = details;
          }
          proposedDictionaryEntries.push(proposal);
        }
      }
    }
  }

  // Validate bodyMarkup and annotation ID cross-references
  const markupIssues = validateMarkupAgainstAnnotations(bodyMarkup, parsedKeys);
  issues.push(...markupIssues);

  // Also ensure body parser runs cleanly even if no annotations block exists
  if (delimiterIndex === -1 && parsedKeys.length === 0) {
    const parsed = parseBodyMarkup(bodyMarkup);
    if (parsed.referencedIds.length > 0 && markupIssues.length === 0) {
      // Defensive guard; validateMarkupAgainstAnnotations already catches missing definitions.
      issues.push({
        severity: 'error',
        code: 'MISSING_ANNOTATIONS_BLOCK',
        message: 'Body contains annotation markers, but no ---annotations--- block was found.',
      });
    }
  }

  const hasError = issues.some((issue) => issue.severity === 'error');
  if (hasError || !title || !language) {
    return { ok: false, proposedDictionaryEntries, issues };
  }

  const generateId = options.generateId ?? defaultUuid;
  const document: TextDocument = {
    schemaVersion: 1,
    id: generateId(),
    title,
    language,
    bodyMarkup,
    annotations,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  if (tags) {
    document.tags = tags;
  }
  if (source) {
    document.source = source;
  }

  return { ok: true, document, proposedDictionaryEntries, issues };
}
