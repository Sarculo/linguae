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

const DB_NAME = 'linguae_v1';
const DB_VERSION = 2;

const STORE_TEXTS = 'texts';
const STORE_DICTIONARIES = 'dictionaries';
const STORE_NOTES = 'notes';
const STORE_CONFLICTS = 'local_conflicts'; // Strictly local-only
const STORE_SYNC_META = 'sync_meta';       // Strictly local-only
const STORE_STARDICT = 'stardict_cache';   // Strictly local-only
const STORE_SETTINGS = 'settings';         // Strictly local-only

const SETTINGS_KEY = 'app_settings';
const PASSWORD_KEY = 'webdav_password';
const GITHUB_TOKEN_KEY = 'github_token';

function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/**
 * Browser & iOS PWA IndexedDB storage adapter.
 * Keeps `local_conflicts`, `sync_meta`, `stardict_cache`, and `settings`
 * strictly separated from syncable `texts` and `dictionaries` object stores.
 */
export class IndexedDbStorage implements PlatformStorage {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_TEXTS)) {
          db.createObjectStore(STORE_TEXTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_DICTIONARIES)) {
          db.createObjectStore(STORE_DICTIONARIES, { keyPath: 'language' });
        }
        if (!db.objectStoreNames.contains(STORE_NOTES)) {
          db.createObjectStore(STORE_NOTES, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_CONFLICTS)) {
          db.createObjectStore(STORE_CONFLICTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_SYNC_META)) {
          db.createObjectStore(STORE_SYNC_META);
        }
        if (!db.objectStoreNames.contains(STORE_STARDICT)) {
          db.createObjectStore(STORE_STARDICT, { keyPath: 'name' });
        }
        if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
          db.createObjectStore(STORE_SETTINGS);
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
    });

    return this.dbPromise;
  }

  async listTexts(includeDeleted = false): Promise<TextDocument[]> {
    const db = await this.open();
    const tx = db.transaction(STORE_TEXTS, 'readonly');
    const all = (await reqToPromise(tx.objectStore(STORE_TEXTS).getAll())) as TextDocument[];
    const filtered = includeDeleted ? all : all.filter((doc) => !doc.deletedAt);
    return filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getText(id: string): Promise<TextDocument | null> {
    const db = await this.open();
    const tx = db.transaction(STORE_TEXTS, 'readonly');
    const doc = (await reqToPromise(tx.objectStore(STORE_TEXTS).get(id))) as TextDocument | undefined;
    return doc ?? null;
  }

  async putText(doc: TextDocument, options?: PutOptions): Promise<void> {
    const db = await this.open();
    const tx = db.transaction([STORE_TEXTS, STORE_SYNC_META], 'readwrite');
    tx.objectStore(STORE_TEXTS).put(doc);

    if (options?.markDirty !== false) {
      const syncStore = tx.objectStore(STORE_SYNC_META);
      const syncKey = `text:${doc.id}`;
      const existing = (await reqToPromise(syncStore.get(syncKey))) as TextSyncRecord | undefined;
      syncStore.put(
        {
          id: doc.id,
          etag: existing?.etag,
          lastSyncedAt: existing?.lastSyncedAt,
          dirty: true,
        } satisfies TextSyncRecord,
        syncKey,
      );
    }

    await txDone(tx);
  }

  async deleteText(id: string, now: string = new Date().toISOString()): Promise<void> {
    const existing = await this.getText(id);
    if (!existing) {
      return;
    }
    await this.putText({ ...existing, updatedAt: now, deletedAt: now }, { markDirty: true });
  }

  async listDictionaries(): Promise<DictionaryFile[]> {
    const db = await this.open();
    const tx = db.transaction(STORE_DICTIONARIES, 'readonly');
    const all = (await reqToPromise(tx.objectStore(STORE_DICTIONARIES).getAll())) as DictionaryFile[];
    return all.sort((a, b) => a.language.localeCompare(b.language));
  }

  async getDictionary(language: LanguageCode): Promise<DictionaryFile | null> {
    const db = await this.open();
    const key = normalizeLanguageCode(language);
    const tx = db.transaction(STORE_DICTIONARIES, 'readonly');
    const found = (await reqToPromise(tx.objectStore(STORE_DICTIONARIES).get(key))) as
      | DictionaryFile
      | undefined;
    return found ?? null;
  }

  async putDictionary(file: DictionaryFile, options?: PutOptions): Promise<void> {
    const db = await this.open();
    const key = normalizeLanguageCode(file.language);
    const normalized: DictionaryFile = { ...file, language: key };
    const tx = db.transaction([STORE_DICTIONARIES, STORE_SYNC_META], 'readwrite');
    tx.objectStore(STORE_DICTIONARIES).put(normalized);

    if (options?.markDirty !== false) {
      const syncStore = tx.objectStore(STORE_SYNC_META);
      const syncKey = `dict:${key}`;
      const existing = (await reqToPromise(syncStore.get(syncKey))) as
        | DictionarySyncRecord
        | undefined;
      syncStore.put(
        {
          language: key,
          etag: existing?.etag,
          lastSyncedAt: existing?.lastSyncedAt,
          dirty: true,
        } satisfies DictionarySyncRecord,
        syncKey,
      );
    }

    await txDone(tx);
  }

  async listNotes(includeDeleted = false): Promise<NoteItem[]> {
    const db = await this.open();
    const tx = db.transaction(STORE_NOTES, 'readonly');
    const all = (await reqToPromise(tx.objectStore(STORE_NOTES).getAll())) as NoteItem[];
    const filtered = includeDeleted ? all : all.filter((note) => !note.deletedAt);
    return filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getNote(id: string): Promise<NoteItem | null> {
    const db = await this.open();
    const tx = db.transaction(STORE_NOTES, 'readonly');
    const found = (await reqToPromise(tx.objectStore(STORE_NOTES).get(id))) as NoteItem | undefined;
    return found ?? null;
  }

  async putNote(note: NoteItem, options?: PutOptions): Promise<void> {
    const db = await this.open();
    const tx = db.transaction([STORE_NOTES, STORE_SYNC_META], 'readwrite');
    tx.objectStore(STORE_NOTES).put(note);

    if (options?.markDirty !== false) {
      const syncStore = tx.objectStore(STORE_SYNC_META);
      const syncKey = `note:${note.id}`;
      const existing = (await reqToPromise(syncStore.get(syncKey))) as NoteSyncRecord | undefined;
      syncStore.put(
        {
          id: note.id,
          etag: existing?.etag,
          lastSyncedAt: existing?.lastSyncedAt,
          dirty: true,
        } satisfies NoteSyncRecord,
        syncKey,
      );
    }

    await txDone(tx);
  }

  async deleteNote(id: string, now: string = new Date().toISOString()): Promise<void> {
    const existing = await this.getNote(id);
    if (!existing) {
      return;
    }
    await this.putNote({ ...existing, updatedAt: now, deletedAt: now }, { markDirty: true });
  }

  async listConflicts(): Promise<LocalConflict[]> {
    const db = await this.open();
    const tx = db.transaction(STORE_CONFLICTS, 'readonly');
    return (await reqToPromise(tx.objectStore(STORE_CONFLICTS).getAll())) as LocalConflict[];
  }

  async addConflicts(conflicts: readonly LocalConflict[]): Promise<void> {
    if (conflicts.length === 0) {
      return;
    }
    const db = await this.open();
    const tx = db.transaction(STORE_CONFLICTS, 'readwrite');
    const store = tx.objectStore(STORE_CONFLICTS);
    for (const conflict of conflicts) {
      store.put(conflict);
    }
    await txDone(tx);
  }

  async replaceConflicts(conflicts: readonly LocalConflict[]): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_CONFLICTS, 'readwrite');
    const store = tx.objectStore(STORE_CONFLICTS);
    store.clear();
    for (const conflict of conflicts) {
      store.put(conflict);
    }
    await txDone(tx);
  }

  async getTextSyncRecord(id: string): Promise<TextSyncRecord | null> {
    const db = await this.open();
    const tx = db.transaction(STORE_SYNC_META, 'readonly');
    const rec = (await reqToPromise(tx.objectStore(STORE_SYNC_META).get(`text:${id}`))) as
      | TextSyncRecord
      | undefined;
    return rec ?? null;
  }

  async listTextSyncRecords(): Promise<TextSyncRecord[]> {
    const db = await this.open();
    const tx = db.transaction(STORE_SYNC_META, 'readonly');
    const store = tx.objectStore(STORE_SYNC_META);
    const keys = (await reqToPromise(store.getAllKeys())) as IDBValidKey[];
    const values: TextSyncRecord[] = [];
    for (const key of keys) {
      if (typeof key === 'string' && key.startsWith('text:')) {
        const val = (await reqToPromise(store.get(key))) as TextSyncRecord | undefined;
        if (val) {
          values.push(val);
        }
      }
    }
    return values;
  }

  async putTextSyncRecord(record: TextSyncRecord): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_SYNC_META, 'readwrite');
    tx.objectStore(STORE_SYNC_META).put(record, `text:${record.id}`);
    await txDone(tx);
  }

  async getDictSyncRecord(language: LanguageCode): Promise<DictionarySyncRecord | null> {
    const db = await this.open();
    const key = normalizeLanguageCode(language);
    const tx = db.transaction(STORE_SYNC_META, 'readonly');
    const rec = (await reqToPromise(tx.objectStore(STORE_SYNC_META).get(`dict:${key}`))) as
      | DictionarySyncRecord
      | undefined;
    return rec ?? null;
  }

  async listDictSyncRecords(): Promise<DictionarySyncRecord[]> {
    const db = await this.open();
    const tx = db.transaction(STORE_SYNC_META, 'readonly');
    const store = tx.objectStore(STORE_SYNC_META);
    const keys = (await reqToPromise(store.getAllKeys())) as IDBValidKey[];
    const values: DictionarySyncRecord[] = [];
    for (const key of keys) {
      if (typeof key === 'string' && key.startsWith('dict:')) {
        const val = (await reqToPromise(store.get(key))) as DictionarySyncRecord | undefined;
        if (val) {
          values.push(val);
        }
      }
    }
    return values;
  }

  async putDictSyncRecord(record: DictionarySyncRecord): Promise<void> {
    const db = await this.open();
    const key = normalizeLanguageCode(record.language);
    const tx = db.transaction(STORE_SYNC_META, 'readwrite');
    tx.objectStore(STORE_SYNC_META).put({ ...record, language: key }, `dict:${key}`);
    await txDone(tx);
  }

  async getNoteSyncRecord(id: string): Promise<NoteSyncRecord | null> {
    const db = await this.open();
    const tx = db.transaction(STORE_SYNC_META, 'readonly');
    const rec = (await reqToPromise(tx.objectStore(STORE_SYNC_META).get(`note:${id}`))) as
      | NoteSyncRecord
      | undefined;
    return rec ?? null;
  }

  async listNoteSyncRecords(): Promise<NoteSyncRecord[]> {
    const db = await this.open();
    const tx = db.transaction(STORE_SYNC_META, 'readonly');
    const store = tx.objectStore(STORE_SYNC_META);
    const keys = (await reqToPromise(store.getAllKeys())) as IDBValidKey[];
    const values: NoteSyncRecord[] = [];
    for (const key of keys) {
      if (typeof key === 'string' && key.startsWith('note:')) {
        const val = (await reqToPromise(store.get(key))) as NoteSyncRecord | undefined;
        if (val) {
          values.push(val);
        }
      }
    }
    return values;
  }

  async putNoteSyncRecord(record: NoteSyncRecord): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_SYNC_META, 'readwrite');
    tx.objectStore(STORE_SYNC_META).put(record, `note:${record.id}`);
    await txDone(tx);
  }

  async listStarDictPacks(): Promise<StarDictCachePack[]> {
    const db = await this.open();
    const tx = db.transaction(STORE_STARDICT, 'readonly');
    const all = (await reqToPromise(tx.objectStore(STORE_STARDICT).getAll())) as StarDictCachePack[];
    return all.sort((a, b) => a.name.localeCompare(b.name));
  }

  async getStarDictPack(name: string): Promise<StarDictCachePack | null> {
    const db = await this.open();
    const tx = db.transaction(STORE_STARDICT, 'readonly');
    const found = (await reqToPromise(tx.objectStore(STORE_STARDICT).get(name))) as
      | StarDictCachePack
      | undefined;
    return found ?? null;
  }

  async putStarDictPack(pack: StarDictCachePack): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_STARDICT, 'readwrite');
    tx.objectStore(STORE_STARDICT).put(pack);
    await txDone(tx);
  }

  async deleteStarDictPack(name: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_STARDICT, 'readwrite');
    tx.objectStore(STORE_STARDICT).delete(name);
    await txDone(tx);
  }

  async getSettings(): Promise<AppSettings> {
    const db = await this.open();
    const tx = db.transaction(STORE_SETTINGS, 'readonly');
    const stored = (await reqToPromise(tx.objectStore(STORE_SETTINGS).get(SETTINGS_KEY))) as
      | Partial<AppSettings>
      | undefined;
    return { ...DEFAULT_APP_SETTINGS, ...stored };
  }

  async putSettings(settings: AppSettings): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_SETTINGS, 'readwrite');
    tx.objectStore(STORE_SETTINGS).put(settings, SETTINGS_KEY);
    await txDone(tx);
  }

  async getWebDavPassword(): Promise<string> {
    const db = await this.open();
    const tx = db.transaction(STORE_SETTINGS, 'readonly');
    const stored = (await reqToPromise(tx.objectStore(STORE_SETTINGS).get(PASSWORD_KEY))) as
      | string
      | undefined;
    return stored ?? '';
  }

  async setWebDavPassword(password: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_SETTINGS, 'readwrite');
    tx.objectStore(STORE_SETTINGS).put(password, PASSWORD_KEY);
    await txDone(tx);
  }

  async getGithubToken(): Promise<string> {
    const db = await this.open();
    const tx = db.transaction(STORE_SETTINGS, 'readonly');
    const stored = (await reqToPromise(tx.objectStore(STORE_SETTINGS).get(GITHUB_TOKEN_KEY))) as
      | string
      | undefined;
    return stored ?? '';
  }

  async setGithubToken(token: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_SETTINGS, 'readwrite');
    tx.objectStore(STORE_SETTINGS).put(token.trim(), GITHUB_TOKEN_KEY);
    await txDone(tx);
  }
}
