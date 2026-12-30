import {
  normalizeExplanationForComparison,
  normalizeHeadwordDisplay,
  normalizeHeadwordKey,
  normalizeLanguageCode,
} from '../dictionary';
import type {
  DictionaryEntry,
  DictionaryFile,
  LanguageCode,
  LocalConflict,
  ProposedDictionaryEntry,
} from '../models';

export interface ImportMergeOptions {
  sourceLabel: string;
  now?: string;
  generateConflictId?: () => string;
}

export interface ImportMergeSummary {
  added: number;
  detailsFilled: number;
  unchanged: number;
  conflicts: number;
  skippedEmpty: number;
}

export interface ApplyDictionaryImportResult {
  dictionary: DictionaryFile;
  /** STRICTLY LOCAL-ONLY conflicts; never written inside DictionaryFile or synced to WebDAV. */
  newConflicts: LocalConflict[];
  summary: ImportMergeSummary;
}

export type ConflictResolution =
  | { action: 'keep_current' }
  | { action: 'use_incoming' }
  | { action: 'manual_merge'; explanation: string; details?: string };

export interface ResolveConflictResult {
  dictionary: DictionaryFile;
  conflicts: LocalConflict[];
}

function defaultUuid(): string {
  return crypto.randomUUID();
}

export function createEmptyDictionaryFile(
  language: LanguageCode,
  now: string = new Date().toISOString(),
): DictionaryFile {
  return {
    schemaVersion: 1,
    language: normalizeLanguageCode(language),
    entries: {},
    updatedAt: now,
  };
}

/**
 * Safe-import merge engine (DEC-014):
 * - Auto-adds missing (or tombstoned) entries with non-empty explanations.
 * - Leaves matching entries unchanged (filling empty `details` when supplied).
 * - NEVER silently overwrites an existing active entry whose explanation differs;
 *   emits a strictly local-only `LocalConflict` instead.
 */
export function applyDictionaryImport(
  existing: DictionaryFile,
  incoming: readonly ProposedDictionaryEntry[],
  options: ImportMergeOptions,
): ApplyDictionaryImportResult {
  const now = options.now ?? new Date().toISOString();
  const generateConflictId = options.generateConflictId ?? defaultUuid;
  const language = normalizeLanguageCode(existing.language);

  const nextEntries: Record<string, DictionaryEntry> = { ...existing.entries };
  const newConflicts: LocalConflict[] = [];
  const summary: ImportMergeSummary = {
    added: 0,
    detailsFilled: 0,
    unchanged: 0,
    conflicts: 0,
    skippedEmpty: 0,
  };

  let didMutateDictionary = false;

  for (const proposal of incoming) {
    const displayHeadword = normalizeHeadwordDisplay(proposal.headword);
    if (displayHeadword.length === 0) {
      summary.skippedEmpty++;
      continue;
    }

    const key = normalizeHeadwordKey(displayHeadword, language);
    const incomingExplanation = proposal.explanation?.trim() ?? '';
    const incomingDetails = proposal.details?.trim() ?? '';
    const current = nextEntries[key];
    const isActive = current !== undefined && !current.deletedAt;

    if (!isActive) {
      if (incomingExplanation.length === 0) {
        summary.skippedEmpty++;
        continue;
      }
      const newEntry: DictionaryEntry = {
        headword: displayHeadword,
        explanation: incomingExplanation,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      if (incomingDetails.length > 0) {
        newEntry.details = incomingDetails;
      }
      nextEntries[key] = newEntry;
      summary.added++;
      didMutateDictionary = true;
      continue;
    }

    // Active entry already exists
    const existingDetailsTrimmed = current.details?.trim() ?? '';

    if (incomingExplanation.length === 0) {
      if (existingDetailsTrimmed.length === 0 && incomingDetails.length > 0) {
        nextEntries[key] = {
          ...current,
          details: incomingDetails,
          updatedAt: now,
        };
        summary.detailsFilled++;
        didMutateDictionary = true;
      } else {
        summary.unchanged++;
      }
      continue;
    }

    const currentNorm = normalizeExplanationForComparison(current.explanation);
    const incomingNorm = normalizeExplanationForComparison(incomingExplanation);

    if (currentNorm === incomingNorm) {
      if (existingDetailsTrimmed.length === 0 && incomingDetails.length > 0) {
        nextEntries[key] = {
          ...current,
          details: incomingDetails,
          updatedAt: now,
        };
        summary.detailsFilled++;
        didMutateDictionary = true;
      } else {
        summary.unchanged++;
      }
      continue;
    }

    // Differing explanation: never overwrite; emit a local-only conflict.
    const conflict: LocalConflict = {
      id: generateConflictId(),
      language,
      normalizedHeadword: key,
      displayHeadword: current.headword,
      existingExplanation: current.explanation,
      incomingExplanation,
      sourceLabel: options.sourceLabel,
      detectedAt: now,
    };
    if (current.details) {
      conflict.existingDetails = current.details;
    }
    if (incomingDetails.length > 0) {
      conflict.incomingDetails = incomingDetails;
    }
    newConflicts.push(conflict);
    summary.conflicts++;
  }

  return {
    dictionary: {
      ...existing,
      language,
      entries: nextEntries,
      updatedAt: didMutateDictionary ? now : existing.updatedAt,
    },
    newConflicts,
    summary,
  };
}

/**
 * Resolve a single local-only conflict without mutating inputs.
 */
export function resolveLocalConflict(
  dictionary: DictionaryFile,
  conflicts: readonly LocalConflict[],
  conflictId: string,
  resolution: ConflictResolution,
  now: string = new Date().toISOString(),
): ResolveConflictResult {
  const target = conflicts.find((c) => c.id === conflictId);
  if (!target) {
    return { dictionary, conflicts: [...conflicts] };
  }

  const remaining = conflicts.filter((c) => c.id !== conflictId);

  if (resolution.action === 'keep_current') {
    return { dictionary, conflicts: remaining };
  }

  const key = target.normalizedHeadword;
  const current = dictionary.entries[key];
  const baseCreatedAt = current?.createdAt ?? now;
  const baseHeadword = current?.headword ?? target.displayHeadword;

  if (resolution.action === 'use_incoming') {
    const updated: DictionaryEntry = {
      headword: baseHeadword,
      explanation: target.incomingExplanation,
      createdAt: baseCreatedAt,
      updatedAt: now,
      deletedAt: null,
    };
    const mergedDetails = target.incomingDetails ?? current?.details;
    if (mergedDetails) {
      updated.details = mergedDetails;
    }
    return {
      dictionary: {
        ...dictionary,
        entries: {
          ...dictionary.entries,
          [key]: updated,
        },
        updatedAt: now,
      },
      conflicts: remaining,
    };
  }

  // manual_merge
  const updated: DictionaryEntry = {
    headword: baseHeadword,
    explanation: resolution.explanation.trim(),
    createdAt: baseCreatedAt,
    updatedAt: now,
    deletedAt: null,
  };
  const trimmedDetails = resolution.details?.trim();
  if (trimmedDetails && trimmedDetails.length > 0) {
    updated.details = trimmedDetails;
  }

  return {
    dictionary: {
      ...dictionary,
      entries: {
        ...dictionary.entries,
        [key]: updated,
      },
      updatedAt: now,
    },
    conflicts: remaining,
  };
}
