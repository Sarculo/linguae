import type { DictionaryFile, LanguageCode, LocalConflict, NoteItem, TextDocument } from '../core/models';

export interface PlatformHttpRequest {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  signal?: AbortSignal;
}

export interface PlatformHttpResponse {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface PlatformHttp {
  request(req: PlatformHttpRequest): Promise<PlatformHttpResponse>;
}

export interface TextSyncRecord {
  id: string;
  etag?: string;
  dirty: boolean;
  lastSyncedAt?: string;
}

export interface DictionarySyncRecord {
  language: LanguageCode;
  etag?: string;
  dirty: boolean;
  lastSyncedAt?: string;
}

export interface NoteSyncRecord {
  id: string;
  etag?: string;
  dirty: boolean;
  lastSyncedAt?: string;
}

export interface StarDictCachePack {
  name: string;
  language?: LanguageCode;
  bookname: string;
  ifoText: string;
  idxBytes: Uint8Array;
  dictBytes: Uint8Array;
  isDictDz: boolean;
  isIdxGz: boolean;
  cachedAt: string;
  byteSize: number;
}

export interface AppSettings {
  webdavUrl: string;
  webdavRoot: string;
  webdavUsername: string;
  stardictFolder: string;
  showHighlightsByDefault: boolean;
  fontSizePx: number;
  wiktionaryEnabled: boolean;
  autoCheckUpdates: boolean;
  updateRepo: string;
  annotatePhraseShortcut: string;
  lastSyncedAt?: string;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  webdavUrl: '',
  webdavRoot: '/linguae/',
  webdavUsername: '',
  stardictFolder: '/linguae/stardict/',
  showHighlightsByDefault: false,
  fontSizePx: 19,
  wiktionaryEnabled: true,
  autoCheckUpdates: true,
  updateRepo: 'Sarculo/linguae',
  annotatePhraseShortcut: 'Enter',
};

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  updateAvailable: boolean;
  releaseNotes: string;
  htmlUrl: string;
  assetName?: string;
  assetApiUrl?: string;
  assetDownloadUrl?: string;
  assetSize?: number;
  assetSha256?: string;
}

export interface InstallUpdateResult {
  downloadedPath: string;
  assetName: string;
  sha256Verified: boolean;
  actionTaken: string;
  shouldExitApp: boolean;
}

export interface PlatformUpdater {
  getAppVersion(): Promise<string>;
  checkForUpdate(): Promise<UpdateCheckResult>;
  downloadAndInstallUpdate(check: UpdateCheckResult): Promise<InstallUpdateResult>;
}

export interface PutOptions {
  markDirty?: boolean;
}

/**
 * Storage boundary isolating domain logic from IndexedDB / Tauri SQLite.
 * NOTE: `local_conflicts`, `sync_meta`, `stardict_cache`, and `settings`
 * are STRICTLY LOCAL-ONLY and must NEVER be pushed to WebDAV.
 */
export interface PlatformStorage {
  // Texts
  listTexts(includeDeleted?: boolean): Promise<TextDocument[]>;
  getText(id: string): Promise<TextDocument | null>;
  putText(doc: TextDocument, options?: PutOptions): Promise<void>;
  deleteText(id: string, now?: string): Promise<void>;

  // Dictionaries
  listDictionaries(): Promise<DictionaryFile[]>;
  getDictionary(language: LanguageCode): Promise<DictionaryFile | null>;
  putDictionary(file: DictionaryFile, options?: PutOptions): Promise<void>;

  // Notes
  listNotes(includeDeleted?: boolean): Promise<NoteItem[]>;
  getNote(id: string): Promise<NoteItem | null>;
  putNote(note: NoteItem, options?: PutOptions): Promise<void>;
  deleteNote(id: string, now?: string): Promise<void>;

  // Strictly local-only conflicts (NEVER synced)
  listConflicts(): Promise<LocalConflict[]>;
  addConflicts(conflicts: readonly LocalConflict[]): Promise<void>;
  replaceConflicts(conflicts: readonly LocalConflict[]): Promise<void>;

  // Sync metadata (local-only)
  getTextSyncRecord(id: string): Promise<TextSyncRecord | null>;
  listTextSyncRecords(): Promise<TextSyncRecord[]>;
  putTextSyncRecord(record: TextSyncRecord): Promise<void>;
  getDictSyncRecord(language: LanguageCode): Promise<DictionarySyncRecord | null>;
  listDictSyncRecords(): Promise<DictionarySyncRecord[]>;
  putDictSyncRecord(record: DictionarySyncRecord): Promise<void>;
  getNoteSyncRecord(id: string): Promise<NoteSyncRecord | null>;
  listNoteSyncRecords(): Promise<NoteSyncRecord[]>;
  putNoteSyncRecord(record: NoteSyncRecord): Promise<void>;

  // Local StarDict cache (local-only)
  listStarDictPacks(): Promise<StarDictCachePack[]>;
  getStarDictPack(name: string): Promise<StarDictCachePack | null>;
  putStarDictPack(pack: StarDictCachePack): Promise<void>;
  deleteStarDictPack(name: string): Promise<void>;

  // Settings & credentials (local-only)
  getSettings(): Promise<AppSettings>;
  putSettings(settings: AppSettings): Promise<void>;
  getWebDavPassword(): Promise<string>;
  setWebDavPassword(password: string): Promise<void>;
  getGithubToken(): Promise<string>;
  setGithubToken(token: string): Promise<void>;
}
