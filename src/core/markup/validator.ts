import type { ValidationIssue } from '../models';
import { parseBodyMarkup } from './parser';

/**
 * Validate bodyMarkup syntax and cross-check referenced IDs against defined annotations.
 * Missing definitions are errors; unused definitions are warnings.
 */
export function validateMarkupAgainstAnnotations(
  bodyMarkup: string,
  annotationIds: Iterable<string>,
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

  return issues;
}
