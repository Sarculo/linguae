import { normalizeLanguageCode } from '../dictionary';
import type { DictionaryEntry, DictionaryFile } from '../models';

function parseTimestamp(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Entry-level two-device WebDAV sync merge for Personal Dictionaries (DEC-017).
 * - Validates matching language and schemaVersion === 1.
 * - Uses per-entry `updatedAt` (newer wins; deterministic tie-breaker prefers `remote`).
 * - Preserves `deletedAt` tombstones so deletions propagate safely across devices.
 * - Never embeds LocalConflict records.
 */
export function mergeDictionaryFiles(
  local: DictionaryFile,
  remote: DictionaryFile,
): DictionaryFile {
  if (local.schemaVersion !== 1 || remote.schemaVersion !== 1) {
    throw new Error(
      `Unsupported dictionary schemaVersion (local=${local.schemaVersion}, remote=${remote.schemaVersion}).`,
    );
  }

  const localLang = normalizeLanguageCode(local.language);
  const remoteLang = normalizeLanguageCode(remote.language);
  if (localLang !== remoteLang) {
    throw new Error(`Cannot merge dictionaries for different languages ("${localLang}" vs "${remoteLang}").`);
  }

  const mergedEntries: Record<string, DictionaryEntry> = {};
  const allKeys = new Set([...Object.keys(local.entries), ...Object.keys(remote.entries)]);
  let latestUpdatedAt = parseTimestamp(local.updatedAt) >= parseTimestamp(remote.updatedAt)
    ? local.updatedAt
    : remote.updatedAt;

  for (const key of allKeys) {
    const localEntry = local.entries[key];
    const remoteEntry = remote.entries[key];

    let winner: DictionaryEntry;
    if (localEntry && !remoteEntry) {
      winner = { ...localEntry };
    } else if (!localEntry && remoteEntry) {
      winner = { ...remoteEntry };
    } else if (localEntry && remoteEntry) {
      const localTime = parseTimestamp(localEntry.updatedAt);
      const remoteTime = parseTimestamp(remoteEntry.updatedAt);
      winner = localTime > remoteTime ? { ...localEntry } : { ...remoteEntry };
    } else {
      continue;
    }

    mergedEntries[key] = winner;
    if (parseTimestamp(winner.updatedAt) > parseTimestamp(latestUpdatedAt)) {
      latestUpdatedAt = winner.updatedAt;
    }
  }

  return {
    schemaVersion: 1,
    language: localLang,
    entries: mergedEntries,
    updatedAt: latestUpdatedAt,
  };
}
