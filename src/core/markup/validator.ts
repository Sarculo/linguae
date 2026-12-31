import type { ValidationIssue } from '../models';
import { parseBodyMarkup } from './parser';

/**
 * Validate bodyMarkup syntax and cross-check referenced IDs against defined annotations
 * (and optionally note citations). Missing definitions are errors; unused definitions are warnings.
 */
export function validateMarkupAgainstAnnotations(
  bodyMarkup: string,
  annotationIds: Iterable<string>,
  noteCitationIds?: Iterable<string>,
): ValidationIssue[] {
  const parsed = parseBodyMarkup(bodyMarkup);
  const issues: ValidationIssue[] = [...parsed.errors];
  const definedSet = new Set(annotationIds);
  const referencedSet = new Set(parsed.referencedIds);

  for (const refId of parsed.referencedIds) {
    if (!definedSet.has(refId)) {
      issues.push({
        severity: 'error',
        code: 'MISSING_ANNOTATION_DEFINITION',
        message: `Body references annotation ID "${refId}", but no matching entry exists in annotations.`,
        annotationId: refId,
      });
    }
  }

  for (const defId of definedSet) {
    if (!referencedSet.has(defId)) {
      issues.push({
        severity: 'warning',
        code: 'UNUSED_ANNOTATION_DEFINITION',
        message: `Annotation ID "${defId}" is defined but not referenced in the body text.`,
        annotationId: defId,
      });
    }
  }

  if (noteCitationIds) {
    const definedNotes = new Set(noteCitationIds);
    const referencedNotes = new Set(parsed.referencedNoteCitationIds);

    for (const refId of parsed.referencedNoteCitationIds) {
      if (!definedNotes.has(refId)) {
        issues.push({
          severity: 'error',
          code: 'MISSING_NOTE_CITATION_DEFINITION',
          message: `Body references note citation "[^${refId}]", but no matching citation entry exists.`,
          annotationId: refId,
        });
      }
    }

    for (const defId of definedNotes) {
      if (!referencedNotes.has(defId)) {
        issues.push({
          severity: 'warning',
          code: 'UNUSED_NOTE_CITATION_DEFINITION',
          message: `Note citation ID "${defId}" is defined but not referenced in the body text.`,
          annotationId: defId,
        });
      }
    }
  }

  return issues;
}
