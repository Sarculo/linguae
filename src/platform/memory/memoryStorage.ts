import { normalizeLanguageCode } from '../../core/dictionary';
import type { DictionaryFile, LanguageCode, LocalConflict, NoteItem, TextDocument } from '../../core/models';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type DictionarySyncRecord,
  type NoteSyncRecord,
  type PlatformStorage,
  type PutOptions,
  type StarDictCachePack,
  type TextSyncRecord,
} from '../types';

function clone<T>(value: T): T {
  return structuredClone(value);
}

/**
 * In-memory PlatformStorage adapter used by Vitest unit and UI contract tests.
 */
export class MemoryStorage implements PlatformStorage {
  private readonly texts = new Map<string, TextDocument>();
  private readonly dictionaries = new Map<LanguageCode, DictionaryFile>();
  private readonly notes = new Map<string, NoteItem>();
  private conflicts: LocalConflict[] = [];
  private readonly textSync = new Map<string, TextSyncRecord>();
  private readonly dictSync = new Map<LanguageCode, DictionarySyncRecord>();
  private readonly noteSync = new Map<string, NoteSyncRecord>();
  private readonly starDictPacks = new Map<string, StarDictCachePack>();
  private settings: AppSettings = { ...DEFAULT_APP_SETTINGS };
  private webdavPassword = '';
  private githubToken = '';

  async listTexts(includeDeleted = false): Promise<TextDocument[]> {
    const all = Array.from(this.texts.values()).map(clone);
    const filtered = includeDeleted ? all : all.filter((doc) => !doc.deletedAt);
    return filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getText(id: string): Promise<TextDocument | null> {
    const found = this.texts.get(id);
    return found ? clone(found) : null;
  }

  async putText(doc: TextDocument, options?: PutOptions): Promise<void> {
    this.texts.set(doc.id, clone(doc));
    if (options?.markDirty !== false) {
      const prev = this.textSync.get(doc.id);
      this.textSync.set(doc.id, {
        id: doc.id,
        etag: prev?.etag,
        lastSyncedAt: prev?.lastSyncedAt,
        dirty: true,
      });
    }
  }

  async deleteText(id: string, now: string = new Date().toISOString()): Promise<void> {
    const existing = this.texts.get(id);
    if (!existing) {
      return;
    }
    const tombstoned: TextDocument = {
      ...existing,
      updatedAt: now,
      deletedAt: now,
    };
    await this.putText(tombstoned, { markDirty: true });
  }

  async listDictionaries(): Promise<DictionaryFile[]> {
    return Array.from(this.dictionaries.values())
      .map(clone)
      .sort((a, b) => a.language.localeCompare(b.language));
  }

  async getDictionary(language: LanguageCode): Promise<DictionaryFile | null> {
    const key = normalizeLanguageCode(language);
    const found = this.dictionaries.get(key);
    return found ? clone(found) : null;
  }

  async putDictionary(file: DictionaryFile, options?: PutOptions): Promise<void> {
    const key = normalizeLanguageCode(file.language);
    const normalized: DictionaryFile = { ...clone(file), language: key };
    this.dictionaries.set(key, normalized);
    if (options?.markDirty !== false) {
      const prev = this.dictSync.get(key);
      this.dictSync.set(key, {
        language: key,
        etag: prev?.etag,
        lastSyncedAt: prev?.lastSyncedAt,
        dirty: true,
      });
    }
  }

  async listNotes(includeDeleted = false): Promise<NoteItem[]> {
    const all = Array.from(this.notes.values()).map(clone);
    const filtered = includeDeleted ? all : all.filter((note) => !note.deletedAt);
    return filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getNote(id: string): Promise<NoteItem | null> {
    const found = this.notes.get(id);
    return found ? clone(found) : null;
  }

  async putNote(note: NoteItem, options?: PutOptions): Promise<void> {
    this.notes.set(note.id, clone(note));
    if (options?.markDirty !== false) {
      const prev = this.noteSync.get(note.id);
      this.noteSync.set(note.id, {
        id: note.id,
        etag: prev?.etag,
        lastSyncedAt: prev?.lastSyncedAt,
        dirty: true,
      });
    }
  }

  async deleteNote(id: string, now: string = new Date().toISOString()): Promise<void> {
    const existing = this.notes.get(id);
    if (!existing) {
      return;
    }
    const tombstoned: NoteItem = {
      ...existing,
      updatedAt: now,
      deletedAt: now,
    };
    await this.putNote(tombstoned, { markDirty: true });
  }

  async listConflicts(): Promise<LocalConflict[]> {
    return this.conflicts.map(clone);
  }

  async addConflicts(conflicts: readonly LocalConflict[]): Promise<void> {
    if (conflicts.length === 0) {
      return;
    }
    this.conflicts = [...this.conflicts, ...conflicts.map(clone)];
  }

  async replaceConflicts(conflicts: readonly LocalConflict[]): Promise<void> {
    this.conflicts = conflicts.map(clone);
  }

  async getTextSyncRecord(id: string): Promise<TextSyncRecord | null> {
    const rec = this.textSync.get(id);
    return rec ? clone(rec) : null;
  }

  async listTextSyncRecords(): Promise<TextSyncRecord[]> {
    return Array.from(this.textSync.values()).map(clone);
  }

  async putTextSyncRecord(record: TextSyncRecord): Promise<void> {
    this.textSync.set(record.id, clone(record));
  }

  async getDictSyncRecord(language: LanguageCode): Promise<DictionarySyncRecord | null> {
    const rec = this.dictSync.get(normalizeLanguageCode(language));
    return rec ? clone(rec) : null;
  }

  async listDictSyncRecords(): Promise<DictionarySyncRecord[]> {
    return Array.from(this.dictSync.values()).map(clone);
  }

  async putDictSyncRecord(record: DictionarySyncRecord): Promise<void> {
    const key = normalizeLanguageCode(record.language);
    this.dictSync.set(key, { ...clone(record), language: key });
  }

  async getNoteSyncRecord(id: string): Promise<NoteSyncRecord | null> {
    const rec = this.noteSync.get(id);
    return rec ? clone(rec) : null;
  }

  async listNoteSyncRecords(): Promise<NoteSyncRecord[]> {
    return Array.from(this.noteSync.values()).map(clone);
  }

  async putNoteSyncRecord(record: NoteSyncRecord): Promise<void> {
    this.noteSync.set(record.id, clone(record));
  }

  async listStarDictPacks(): Promise<StarDictCachePack[]> {
    return Array.from(this.starDictPacks.values())
      .map(clone)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async getStarDictPack(name: string): Promise<StarDictCachePack | null> {
    const found = this.starDictPacks.get(name);
    return found ? clone(found) : null;
  }

  async putStarDictPack(pack: StarDictCachePack): Promise<void> {
    this.starDictPacks.set(pack.name, clone(pack));
  }

  async deleteStarDictPack(name: string): Promise<void> {
    this.starDictPacks.delete(name);
  }

  async getSettings(): Promise<AppSettings> {
    return clone(this.settings);
  }

  async putSettings(settings: AppSettings): Promise<void> {
    this.settings = clone(settings);
  }

  async getWebDavPassword(): Promise<string> {
    return this.webdavPassword;
  }

  async setWebDavPassword(password: string): Promise<void> {
    this.webdavPassword = password;
  }

  async getGithubToken(): Promise<string> {
    return this.githubToken;
  }

  async setGithubToken(token: string): Promise<void> {
    this.githubToken = token;
  }
}
