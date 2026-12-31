import { invoke } from '@tauri-apps/api/core';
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

interface StarDictPackWire {
  name: string;
  language?: string;
  bookname: string;
  ifoText: string;
  idxBase64: string;
  dictBase64: string;
  isDictDz: boolean;
  isIdxGz: boolean;
  cachedAt: string;
  byteSize: number;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (!b64) {
    return new Uint8Array(0);
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function wireToPack(w: StarDictPackWire): StarDictCachePack {
  return {
    name: w.name,
    language: w.language,
    bookname: w.bookname,
    ifoText: w.ifoText,
    idxBytes: base64ToBytes(w.idxBase64),
    dictBytes: base64ToBytes(w.dictBase64),
    isDictDz: w.isDictDz,
    isIdxGz: w.isIdxGz,
    cachedAt: w.cachedAt,
    byteSize: w.byteSize,
  };
}

function packToWire(p: StarDictCachePack): StarDictPackWire {
  return {
    name: p.name,
    language: p.language,
    bookname: p.bookname,
    ifoText: p.ifoText,
    idxBase64: bytesToBase64(p.idxBytes),
    dictBase64: bytesToBase64(p.dictBytes),
    isDictDz: p.isDictDz,
    isIdxGz: p.isIdxGz,
    cachedAt: p.cachedAt,
    byteSize: p.byteSize,
  };
}

/**
 * Tauri v2 storage adapter backed directly by `linguae_core::LocalFileStorage`
 * inside the OS application data directory (shared with the standalone desktop TUI/CLI).
 */
export class TauriStorage implements PlatformStorage {
  listTexts(includeDeleted = false): Promise<TextDocument[]> {
    return invoke('linguae_storage_list_texts', { includeDeleted });
  }

  getText(id: string): Promise<TextDocument | null> {
    return invoke('linguae_storage_get_text', { id });
  }

  putText(doc: TextDocument, options?: PutOptions): Promise<void> {
    return invoke('linguae_storage_put_text', { doc, markDirty: options?.markDirty !== false });
  }

  deleteText(id: string, now?: string): Promise<void> {
    return invoke('linguae_storage_delete_text', { id, now: now ?? new Date().toISOString() });
  }

  listDictionaries(): Promise<DictionaryFile[]> {
    return invoke('linguae_storage_list_dictionaries');
  }

  getDictionary(language: LanguageCode): Promise<DictionaryFile | null> {
    return invoke('linguae_storage_get_dictionary', { language });
  }

  putDictionary(file: DictionaryFile, options?: PutOptions): Promise<void> {
    return invoke('linguae_storage_put_dictionary', {
      file,
      markDirty: options?.markDirty !== false,
    });
  }

  listNotes(includeDeleted = false): Promise<NoteItem[]> {
    return invoke('linguae_storage_list_notes', { includeDeleted });
  }

  getNote(id: string): Promise<NoteItem | null> {
    return invoke('linguae_storage_get_note', { id });
  }

  putNote(note: NoteItem, options?: PutOptions): Promise<void> {
    return invoke('linguae_storage_put_note', { note, markDirty: options?.markDirty !== false });
  }

  deleteNote(id: string, now?: string): Promise<void> {
    return invoke('linguae_storage_delete_note', { id, now: now ?? new Date().toISOString() });
  }

  listConflicts(): Promise<LocalConflict[]> {
    return invoke('linguae_storage_list_conflicts');
  }

  addConflicts(conflicts: readonly LocalConflict[]): Promise<void> {
    return invoke('linguae_storage_add_conflicts', { conflicts });
  }

  replaceConflicts(conflicts: readonly LocalConflict[]): Promise<void> {
    return invoke('linguae_storage_replace_conflicts', { conflicts });
  }

  getTextSyncRecord(id: string): Promise<TextSyncRecord | null> {
    return invoke('linguae_storage_get_text_sync', { id });
  }

  listTextSyncRecords(): Promise<TextSyncRecord[]> {
    return invoke('linguae_storage_list_text_sync');
  }

  putTextSyncRecord(record: TextSyncRecord): Promise<void> {
    return invoke('linguae_storage_put_text_sync', { record });
  }

  getDictSyncRecord(language: LanguageCode): Promise<DictionarySyncRecord | null> {
    return invoke('linguae_storage_get_dict_sync', { language });
  }

  listDictSyncRecords(): Promise<DictionarySyncRecord[]> {
    return invoke('linguae_storage_list_dict_sync');
  }

  putDictSyncRecord(record: DictionarySyncRecord): Promise<void> {
    return invoke('linguae_storage_put_dict_sync', { record });
  }

  getNoteSyncRecord(id: string): Promise<NoteSyncRecord | null> {
    return invoke('linguae_storage_get_note_sync', { id });
  }

  listNoteSyncRecords(): Promise<NoteSyncRecord[]> {
    return invoke('linguae_storage_list_note_sync');
  }

  putNoteSyncRecord(record: NoteSyncRecord): Promise<void> {
    return invoke('linguae_storage_put_note_sync', { record });
  }

  async listStarDictPacks(): Promise<StarDictCachePack[]> {
    const raw = await invoke<StarDictPackWire[]>('linguae_storage_stardict_list');
    return raw.map(wireToPack);
  }

  async getStarDictPack(name: string): Promise<StarDictCachePack | null> {
    const raw = await invoke<StarDictPackWire | null>('linguae_storage_stardict_get', { name });
    return raw ? wireToPack(raw) : null;
  }

  putStarDictPack(pack: StarDictCachePack): Promise<void> {
    return invoke('linguae_storage_stardict_put', { pack: packToWire(pack) });
  }

  deleteStarDictPack(name: string): Promise<void> {
    return invoke('linguae_storage_stardict_delete', { name });
  }

  async getSettings(): Promise<AppSettings> {
    const stored = await invoke<Partial<AppSettings>>('linguae_storage_settings_get');
    return { ...DEFAULT_APP_SETTINGS, ...stored };
  }

  putSettings(settings: AppSettings): Promise<void> {
    return invoke('linguae_storage_settings_put', { settings });
  }

  getWebDavPassword(): Promise<string> {
    return invoke('linguae_storage_password_get');
  }

  setWebDavPassword(password: string): Promise<void> {
    return invoke('linguae_storage_password_set', { password });
  }

  getGithubToken(): Promise<string> {
    return invoke('linguae_storage_github_token_get');
  }

  setGithubToken(token: string): Promise<void> {
    return invoke('linguae_storage_github_token_set', { token });
  }
}
