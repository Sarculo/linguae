import type { PlatformStorage } from '../../platform/types';
import { normalizeLanguageCode } from '../dictionary';
import { mergeDictionaryFiles } from '../merge';
import type { DictionaryFile, NoteItem, TextDocument } from '../models';
import type { SyncBackend, SyncReport } from './types';

export interface RunSyncOptions {
  now?: string;
  generateId?: () => string;
}

function defaultUuid(): string {
  return crypto.randomUUID();
}

function stripJsonExtension(fileName: string): string {
  return fileName.endsWith('.json') ? fileName.slice(0, -5) : fileName;
}

function dictsEqual(a: DictionaryFile, b: DictionaryFile): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Synchronizes Texts and Personal Dictionaries between PlatformStorage and SyncBackend.
 *
 * CRITICAL INVARIANTS:
 * - LocalConflict records are NEVER read, serialized, or uploaded.
 * - StarDict local caches and credentials are NEVER uploaded.
 * - Concurrent text edits preserve BOTH copies by creating a conflict-copy TextDocument.
 * - Personal Dictionaries merge entry-by-entry via `mergeDictionaryFiles`.
 */
export async function runSync(
  storage: PlatformStorage,
  backend: SyncBackend,
  options: RunSyncOptions = {},
): Promise<SyncReport> {
  const now = options.now ?? new Date().toISOString();
  const generateId = options.generateId ?? defaultUuid;
  const report: SyncReport = {
    textsPulled: 0,
    textsPushed: 0,
    textConflictCopies: 0,
    dictionariesPulled: 0,
    dictionariesPushed: 0,
    dictionariesMerged: 0,
    notesPulled: 0,
    notesPushed: 0,
    noteConflictCopies: 0,
    errors: [],
    syncedAt: now,
  };

  await backend.ensureLayout();

  const remoteMeta = await backend.getMeta();
  if (!remoteMeta) {
    await backend.putMeta({
      schemaVersion: 1,
      app: 'linguae',
      createdAt: now,
      updatedAt: now,
    });
  }

  // --- 1. Sync Texts ---
  const remoteTextEntries = await backend.listTexts();
  const remoteTextMap = new Map(
    remoteTextEntries.map((entry) => [stripJsonExtension(entry.name), entry]),
  );
  const localTexts = await storage.listTexts(true);
  const localTextMap = new Map(localTexts.map((doc) => [doc.id, doc]));
  const allTextIds = new Set([...remoteTextMap.keys(), ...localTextMap.keys()]);

  for (const id of allTextIds) {
    const remoteEntry = remoteTextMap.get(id);
    const localDoc = localTextMap.get(id);
    const syncRec = await storage.getTextSyncRecord(id);

    try {
      if (remoteEntry && !localDoc) {
        // Remote only -> pull
        const remote = await backend.getText(id);
        if (remote) {
          await storage.putText(remote.data, { markDirty: false });
          await storage.putTextSyncRecord({
            id,
            etag: remote.etag ?? remoteEntry.etag,
            dirty: false,
            lastSyncedAt: now,
          });
          report.textsPulled++;
        }
        continue;
      }

      if (!remoteEntry && localDoc) {
        // Local only -> push
        const putRes = await backend.putText(localDoc);
        await storage.putTextSyncRecord({
          id,
          etag: putRes.etag,
          dirty: false,
          lastSyncedAt: now,
        });
        report.textsPushed++;
        continue;
      }

      if (remoteEntry && localDoc) {
        const isDirty = Boolean(syncRec?.dirty);
        const remoteChanged = Boolean(
          remoteEntry.etag && syncRec?.etag && remoteEntry.etag !== syncRec.etag,
        );

        if (!isDirty && (remoteChanged || !syncRec?.etag)) {
          const remote = await backend.getText(id);
          if (remote) {
            if (remote.data.updatedAt !== localDoc.updatedAt) {
              await storage.putText(remote.data, { markDirty: false });
              report.textsPulled++;
            }
            await storage.putTextSyncRecord({
              id,
              etag: remote.etag ?? remoteEntry.etag,
              dirty: false,
              lastSyncedAt: now,
            });
          }
          continue;
        }

        if (isDirty && !remoteChanged) {
          try {
            const putRes = await backend.putText(localDoc, syncRec?.etag);
            await storage.putTextSyncRecord({
              id,
              etag: putRes.etag ?? remoteEntry.etag,
              dirty: false,
              lastSyncedAt: now,
            });
            report.textsPushed++;
            continue;
          } catch (err) {
            if (!(err instanceof Error) || !err.message.startsWith('PRECONDITION_FAILED:')) {
              throw err;
            }
            // Fall through to concurrent edit conflict-copy handling
          }
        }

        // Concurrent edit: preserve remote under original ID, local as conflict copy
        const remote = await backend.getText(id);
        if (!remote) {
          continue;
        }
        if (JSON.stringify(remote.data) === JSON.stringify(localDoc)) {
          await storage.putTextSyncRecord({
            id,
            etag: remote.etag ?? remoteEntry.etag,
            dirty: false,
            lastSyncedAt: now,
          });
          continue;
        }

        const copyId = generateId();
        const conflictCopy: TextDocument = {
          ...localDoc,
          id: copyId,
          title: `${localDoc.title} (conflict copy)`,
          updatedAt: now,
          deletedAt: null,
        };

        await storage.putText(remote.data, { markDirty: false });
        await storage.putTextSyncRecord({
          id,
          etag: remote.etag ?? remoteEntry.etag,
          dirty: false,
          lastSyncedAt: now,
        });
        const copyPut = await backend.putText(conflictCopy);
        await storage.putText(conflictCopy, { markDirty: false });
        await storage.putTextSyncRecord({
          id: copyId,
          etag: copyPut.etag,
          dirty: false,
          lastSyncedAt: now,
        });
        report.textsPulled++;
        report.textConflictCopies++;
        report.textsPushed++;
      }
    } catch (err) {
      report.errors.push(`Text "${id}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // --- 2. Sync Personal Dictionaries (entry-level merge; NO LocalConflict records) ---
  const remoteDictEntries = await backend.listDictionaries();
  const remoteDictMap = new Map(
    remoteDictEntries.map((entry) => [
      normalizeLanguageCode(stripJsonExtension(entry.name)),
      entry,
    ]),
  );
  const localDicts = await storage.listDictionaries();
  const localDictMap = new Map(
    localDicts.map((file) => [normalizeLanguageCode(file.language), file]),
  );
  const allLangs = new Set([...remoteDictMap.keys(), ...localDictMap.keys()]);

  for (const lang of allLangs) {
    const remoteEntry = remoteDictMap.get(lang);
    const localDict = localDictMap.get(lang);
    const syncRec = await storage.getDictSyncRecord(lang);

    try {
      if (remoteEntry && !localDict) {
        const remote = await backend.getDictionary(lang);
        if (remote) {
          await storage.putDictionary(remote.data, { markDirty: false });
          await storage.putDictSyncRecord({
            language: lang,
            etag: remote.etag ?? remoteEntry.etag,
            dirty: false,
            lastSyncedAt: now,
          });
          report.dictionariesPulled++;
        }
        continue;
      }

      if (!remoteEntry && localDict) {
        const putRes = await backend.putDictionary(localDict);
        await storage.putDictSyncRecord({
          language: lang,
          etag: putRes.etag,
          dirty: false,
          lastSyncedAt: now,
        });
        report.dictionariesPushed++;
        continue;
      }

      if (remoteEntry && localDict) {
        const isDirty = Boolean(syncRec?.dirty);
        const remoteChanged = Boolean(
          remoteEntry.etag && syncRec?.etag && remoteEntry.etag !== syncRec.etag,
        );

        if (!isDirty && !remoteChanged && syncRec?.etag) {
          continue;
        }

        const remote = await backend.getDictionary(lang);
        if (!remote) {
          const putRes = await backend.putDictionary(localDict);
          await storage.putDictSyncRecord({
            language: lang,
            etag: putRes.etag,
            dirty: false,
            lastSyncedAt: now,
          });
          report.dictionariesPushed++;
          continue;
        }

        const merged = mergeDictionaryFiles(localDict, remote.data);
        const localDiffers = !dictsEqual(localDict, merged);
        const remoteDiffers = !dictsEqual(remote.data, merged);

        if (localDiffers) {
          await storage.putDictionary(merged, { markDirty: false });
          report.dictionariesMerged++;
        }

        if (remoteDiffers) {
          const putRes = await backend.putDictionary(merged, remote.etag ?? remoteEntry.etag);
          await storage.putDictSyncRecord({
            language: lang,
            etag: putRes.etag ?? remote.etag ?? remoteEntry.etag,
            dirty: false,
            lastSyncedAt: now,
          });
          report.dictionariesPushed++;
        } else {
          await storage.putDictSyncRecord({
            language: lang,
            etag: remote.etag ?? remoteEntry.etag,
            dirty: false,
            lastSyncedAt: now,
          });
          if (localDiffers) {
            report.dictionariesPulled++;
          }
        }
      }
    } catch (err) {
      report.errors.push(
        `Dictionary "${lang}": ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // --- 3. Sync Notes ---
  const remoteNoteEntries = await backend.listNotes();
  const remoteNoteMap = new Map(
    remoteNoteEntries.map((entry) => [stripJsonExtension(entry.name), entry]),
  );
  const localNotes = await storage.listNotes(true);
  const localNoteMap = new Map(localNotes.map((n) => [n.id, n]));
  const allNoteIds = new Set([...remoteNoteMap.keys(), ...localNoteMap.keys()]);

  for (const id of allNoteIds) {
    const remoteEntry = remoteNoteMap.get(id);
    const localNote = localNoteMap.get(id);
    const syncRec = await storage.getNoteSyncRecord(id);

    try {
      if (remoteEntry && !localNote) {
        const remote = await backend.getNote(id);
        if (remote) {
          await storage.putNote(remote.data, { markDirty: false });
          await storage.putNoteSyncRecord({
            id,
            etag: remote.etag ?? remoteEntry.etag,
            dirty: false,
            lastSyncedAt: now,
          });
          report.notesPulled++;
        }
        continue;
      }

      if (!remoteEntry && localNote) {
        const putRes = await backend.putNote(localNote);
        await storage.putNoteSyncRecord({
          id,
          etag: putRes.etag,
          dirty: false,
          lastSyncedAt: now,
        });
        report.notesPushed++;
        continue;
      }

      if (remoteEntry && localNote) {
        const isDirty = Boolean(syncRec?.dirty);
        const remoteChanged = Boolean(
          remoteEntry.etag && syncRec?.etag && remoteEntry.etag !== syncRec.etag,
        );

        if (!isDirty && (remoteChanged || !syncRec?.etag)) {
          const remote = await backend.getNote(id);
          if (remote) {
            if (remote.data.updatedAt !== localNote.updatedAt) {
              await storage.putNote(remote.data, { markDirty: false });
              report.notesPulled++;
            }
            await storage.putNoteSyncRecord({
              id,
              etag: remote.etag ?? remoteEntry.etag,
              dirty: false,
              lastSyncedAt: now,
            });
          }
          continue;
        }

        if (isDirty && !remoteChanged) {
          try {
            const putRes = await backend.putNote(localNote, syncRec?.etag);
            await storage.putNoteSyncRecord({
              id,
              etag: putRes.etag ?? remoteEntry.etag,
              dirty: false,
              lastSyncedAt: now,
            });
            report.notesPushed++;
            continue;
          } catch (err) {
            if (!(err instanceof Error) || !err.message.startsWith('PRECONDITION_FAILED:')) {
              throw err;
            }
          }
        }

        const remote = await backend.getNote(id);
        if (!remote) {
          continue;
        }
        if (JSON.stringify(remote.data) === JSON.stringify(localNote)) {
          await storage.putNoteSyncRecord({
            id,
            etag: remote.etag ?? remoteEntry.etag,
            dirty: false,
            lastSyncedAt: now,
          });
          continue;
        }

        const copyId = generateId();
        const conflictCopy: NoteItem = {
          ...localNote,
          id: copyId,
          header: `${localNote.header} (conflict copy)`,
          updatedAt: now,
          deletedAt: null,
        };

        await storage.putNote(remote.data, { markDirty: false });
        await storage.putNoteSyncRecord({
          id,
          etag: remote.etag ?? remoteEntry.etag,
          dirty: false,
          lastSyncedAt: now,
        });
        const copyPut = await backend.putNote(conflictCopy);
        await storage.putNote(conflictCopy, { markDirty: false });
        await storage.putNoteSyncRecord({
          id: copyId,
          etag: copyPut.etag,
          dirty: false,
          lastSyncedAt: now,
        });
        report.notesPulled++;
        report.noteConflictCopies++;
        report.notesPushed++;
      }
    } catch (err) {
      report.errors.push(`Note "${id}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return report;
}
