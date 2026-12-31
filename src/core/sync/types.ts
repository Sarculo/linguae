import type { DictionaryFile, LanguageCode, NoteItem, SyncMeta, TextDocument } from '../models';

export interface RemoteEntry {
  href: string;
  name: string;
  isCollection: boolean;
  etag?: string;
  lastModified?: string;
  contentLength?: number;
}

export interface RemoteGetResult<T> {
  data: T;
  etag?: string;
}

export interface RemotePutResult {
  etag?: string;
}

/**
 * Transport abstraction isolating domain sync logic from WebDAV (DEC-017).
 * A future custom sync server can implement this interface directly.
 */
export interface SyncBackend {
  testConnection(): Promise<{ ok: boolean; status: number; message: string }>;
  ensureLayout(): Promise<void>;
  getMeta(): Promise<RemoteGetResult<SyncMeta> | null>;
  putMeta(meta: SyncMeta): Promise<RemotePutResult>;

  listTexts(): Promise<RemoteEntry[]>;
  getText(id: string): Promise<RemoteGetResult<TextDocument> | null>;
  putText(doc: TextDocument, ifMatch?: string): Promise<RemotePutResult>;

  listDictionaries(): Promise<RemoteEntry[]>;
  getDictionary(language: LanguageCode): Promise<RemoteGetResult<DictionaryFile> | null>;
  putDictionary(file: DictionaryFile, ifMatch?: string): Promise<RemotePutResult>;

  listNotes(): Promise<RemoteEntry[]>;
  getNote(id: string): Promise<RemoteGetResult<NoteItem> | null>;
  putNote(note: NoteItem, ifMatch?: string): Promise<RemotePutResult>;

  listStarDictPackNames(): Promise<string[]>;
  listStarDictPackFiles(packName: string): Promise<RemoteEntry[]>;
  downloadStarDictFile(packName: string, fileName: string): Promise<Uint8Array>;
}

export interface SyncReport {
  textsPulled: number;
  textsPushed: number;
  textConflictCopies: number;
  dictionariesPulled: number;
  dictionariesPushed: number;
  dictionariesMerged: number;
  notesPulled: number;
  notesPushed: number;
  noteConflictCopies: number;
  errors: string[];
  syncedAt: string;
}
