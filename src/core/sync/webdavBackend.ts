import type { PlatformHttp } from '../../platform/types';
import { normalizeLanguageCode } from '../dictionary';
import type { DictionaryFile, LanguageCode, NoteItem, SyncMeta, TextDocument } from '../models';
import type { RemoteEntry, RemoteGetResult, RemotePutResult, SyncBackend } from './types';
import { parseMultistatusXml } from './webdavXml';

export interface WebDavBackendConfig {
  baseUrl: string;
  rootPath?: string;
  stardictFolder?: string;
  username?: string;
  password?: string;
}

function encodeBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

function normalizePathPrefix(path: string | undefined, fallback: string): string {
  const raw = (path ?? fallback).trim();
  const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
  return withLeading.replace(/\/+/g, '/').replace(/\/$/, '');
}

function assertSupportedSchema(data: unknown, resourceLabel: string): void {
  if (typeof data !== 'object' || data === null) {
    throw new Error(`Invalid JSON payload for ${resourceLabel}.`);
  }
  const version = (data as { schemaVersion?: unknown }).schemaVersion;
  if (typeof version === 'number' && version > 1) {
    throw new Error(
      `Unsupported schemaVersion ${version} in ${resourceLabel}. Please upgrade Linguae before syncing.`,
    );
  }
  if (version !== 1) {
    throw new Error(`Missing or invalid schemaVersion in ${resourceLabel}.`);
  }
}

function isSameCollectionPath(entryHref: string, collectionUrl: string): boolean {
  let entryPath = entryHref;
  let targetPath = collectionUrl;
  try {
    entryPath = new URL(entryHref, collectionUrl).pathname;
  } catch {
    // keep raw
  }
  try {
    targetPath = new URL(collectionUrl).pathname;
  } catch {
    // keep raw
  }
  const normA = entryPath.replace(/\/+$/, '');
  const normB = targetPath.replace(/\/+$/, '');
  return normA === normB || decodeURIComponentSafe(normA) === decodeURIComponentSafe(normB);
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export class WebDavSyncBackend implements SyncBackend {
  private readonly originUrl: string;
  private readonly rootPrefix: string;
  private readonly stardictPrefix: string;
  private readonly authHeader?: string;

  constructor(
    private readonly http: PlatformHttp,
    config: WebDavBackendConfig,
  ) {
    const trimmedBase = config.baseUrl.trim().replace(/\/+$/, '');
    if (!trimmedBase) {
      throw new Error('WebDAV server URL is required.');
    }
    this.originUrl = trimmedBase;
    this.rootPrefix = normalizePathPrefix(config.rootPath, '/linguae');
    this.stardictPrefix = normalizePathPrefix(
      config.stardictFolder,
      `${this.rootPrefix}/stardict`,
    );

    if (config.username || config.password) {
      this.authHeader = `Basic ${encodeBase64Utf8(`${config.username ?? ''}:${config.password ?? ''}`)}`;
    }
  }

  private buildUrl(absolutePath: string): string {
    const normalized = absolutePath.startsWith('/') ? absolutePath : `/${absolutePath}`;
    return `${this.originUrl}${normalized}`;
  }

  private baseHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = { ...extra };
    if (this.authHeader) {
      headers.Authorization = this.authHeader;
    }
    return headers;
  }

  private async mkcol(path: string): Promise<void> {
    const res = await this.http.request({
      method: 'MKCOL',
      url: this.buildUrl(`${path}/`),
      headers: this.baseHeaders(),
    });
    // 201 Created, 405 Method Not Allowed (already exists), 301/409 handled if parent missing
    if (res.status === 201 || res.status === 200 || res.status === 204 || res.status === 405) {
      return;
    }
    if (!res.ok) {
      throw new Error(`WebDAV MKCOL ${path} failed with HTTP ${res.status}`);
    }
  }

  private async propfind(collectionPath: string): Promise<RemoteEntry[]> {
    const url = this.buildUrl(`${collectionPath}/`);
    const res = await this.http.request({
      method: 'PROPFIND',
      url,
      headers: this.baseHeaders({
        Depth: '1',
        'Content-Type': 'application/xml; charset=utf-8',
      }),
    });
    if (res.status === 404) {
      return [];
    }
    if (!res.ok && res.status !== 207) {
      throw new Error(`WebDAV PROPFIND ${collectionPath} failed with HTTP ${res.status}`);
    }
    const xml = await res.text();
    return parseMultistatusXml(xml).filter((entry) => !isSameCollectionPath(entry.href, url));
  }

  async testConnection(): Promise<{ ok: boolean; status: number; message: string }> {
    try {
      const res = await this.http.request({
        method: 'PROPFIND',
        url: this.buildUrl(`${this.rootPrefix}/`),
        headers: this.baseHeaders({ Depth: '0' }),
      });
      if (res.status === 207 || res.ok) {
        return { ok: true, status: res.status, message: 'Connected to WebDAV folder.' };
      }
      if (res.status === 404) {
        return {
          ok: true,
          status: res.status,
          message: 'Server reachable. Root folder will be created on first sync.',
        };
      }
      if (res.status === 401 || res.status === 403) {
        return { ok: false, status: res.status, message: `Authentication failed (HTTP ${res.status}).` };
      }
      return { ok: false, status: res.status, message: `Unexpected HTTP status ${res.status}.` };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async ensureLayout(): Promise<void> {
    await this.mkcol(this.rootPrefix);
    await this.mkcol(`${this.rootPrefix}/texts`);
    await this.mkcol(`${this.rootPrefix}/dictionaries`);
    await this.mkcol(`${this.rootPrefix}/notes`);
  }

  async getMeta(): Promise<RemoteGetResult<SyncMeta> | null> {
    const res = await this.http.request({
      method: 'GET',
      url: this.buildUrl(`${this.rootPrefix}/meta.json`),
      headers: this.baseHeaders(),
    });
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`Failed to fetch meta.json (HTTP ${res.status}).`);
    }
    const data = JSON.parse(await res.text()) as unknown;
    assertSupportedSchema(data, 'meta.json');
    const result: RemoteGetResult<SyncMeta> = { data: data as SyncMeta };
    if (res.headers.etag) {
      result.etag = res.headers.etag;
    }
    return result;
  }

  async putMeta(meta: SyncMeta): Promise<RemotePutResult> {
    const res = await this.http.request({
      method: 'PUT',
      url: this.buildUrl(`${this.rootPrefix}/meta.json`),
      headers: this.baseHeaders({ 'Content-Type': 'application/json; charset=utf-8' }),
      body: JSON.stringify(meta, null, 2),
    });
    if (!res.ok) {
      throw new Error(`Failed to write meta.json (HTTP ${res.status}).`);
    }
    return res.headers.etag ? { etag: res.headers.etag } : {};
  }

  async listTexts(): Promise<RemoteEntry[]> {
    const entries = await this.propfind(`${this.rootPrefix}/texts`);
    return entries.filter((e) => !e.isCollection && e.name.endsWith('.json'));
  }

  async getText(id: string): Promise<RemoteGetResult<TextDocument> | null> {
    const res = await this.http.request({
      method: 'GET',
      url: this.buildUrl(`${this.rootPrefix}/texts/${encodeURIComponent(id)}.json`),
      headers: this.baseHeaders(),
    });
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`Failed to fetch text "${id}" (HTTP ${res.status}).`);
    }
    const data = JSON.parse(await res.text()) as unknown;
    assertSupportedSchema(data, `texts/${id}.json`);
    const result: RemoteGetResult<TextDocument> = { data: data as TextDocument };
    if (res.headers.etag) {
      result.etag = res.headers.etag;
    }
    return result;
  }

  async putText(doc: TextDocument, ifMatch?: string): Promise<RemotePutResult> {
    const headers = this.baseHeaders({ 'Content-Type': 'application/json; charset=utf-8' });
    if (ifMatch) {
      headers['If-Match'] = ifMatch;
    }
    const res = await this.http.request({
      method: 'PUT',
      url: this.buildUrl(`${this.rootPrefix}/texts/${encodeURIComponent(doc.id)}.json`),
      headers,
      body: JSON.stringify(doc, null, 2),
    });
    if (res.status === 412) {
      throw new Error(`PRECONDITION_FAILED:text:${doc.id}`);
    }
    if (!res.ok) {
      throw new Error(`Failed to upload text "${doc.id}" (HTTP ${res.status}).`);
    }
    return res.headers.etag ? { etag: res.headers.etag } : {};
  }

  async listDictionaries(): Promise<RemoteEntry[]> {
    const entries = await this.propfind(`${this.rootPrefix}/dictionaries`);
    return entries.filter((e) => !e.isCollection && e.name.endsWith('.json'));
  }

  async getDictionary(language: LanguageCode): Promise<RemoteGetResult<DictionaryFile> | null> {
    const lang = normalizeLanguageCode(language);
    const res = await this.http.request({
      method: 'GET',
      url: this.buildUrl(`${this.rootPrefix}/dictionaries/${encodeURIComponent(lang)}.json`),
      headers: this.baseHeaders(),
    });
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`Failed to fetch dictionary "${lang}" (HTTP ${res.status}).`);
    }
    const data = JSON.parse(await res.text()) as unknown;
    assertSupportedSchema(data, `dictionaries/${lang}.json`);
    const result: RemoteGetResult<DictionaryFile> = { data: data as DictionaryFile };
    if (res.headers.etag) {
      result.etag = res.headers.etag;
    }
    return result;
  }

  async putDictionary(file: DictionaryFile, ifMatch?: string): Promise<RemotePutResult> {
    const lang = normalizeLanguageCode(file.language);
    const headers = this.baseHeaders({ 'Content-Type': 'application/json; charset=utf-8' });
    if (ifMatch) {
      headers['If-Match'] = ifMatch;
    }
    const res = await this.http.request({
      method: 'PUT',
      url: this.buildUrl(`${this.rootPrefix}/dictionaries/${encodeURIComponent(lang)}.json`),
      headers,
      body: JSON.stringify({ ...file, language: lang }, null, 2),
    });
    if (res.status === 412) {
      throw new Error(`PRECONDITION_FAILED:dict:${lang}`);
    }
    if (!res.ok) {
      throw new Error(`Failed to upload dictionary "${lang}" (HTTP ${res.status}).`);
    }
    return res.headers.etag ? { etag: res.headers.etag } : {};
  }

  async listNotes(): Promise<RemoteEntry[]> {
    const entries = await this.propfind(`${this.rootPrefix}/notes`);
    return entries.filter((e) => !e.isCollection && e.name.endsWith('.json'));
  }

  async getNote(id: string): Promise<RemoteGetResult<NoteItem> | null> {
    const res = await this.http.request({
      method: 'GET',
      url: this.buildUrl(`${this.rootPrefix}/notes/${encodeURIComponent(id)}.json`),
      headers: this.baseHeaders(),
    });
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`Failed to fetch note "${id}" (HTTP ${res.status}).`);
    }
    const data = JSON.parse(await res.text()) as unknown;
    assertSupportedSchema(data, `notes/${id}.json`);
    const result: RemoteGetResult<NoteItem> = { data: data as NoteItem };
    if (res.headers.etag) {
      result.etag = res.headers.etag;
    }
    return result;
  }

  async putNote(note: NoteItem, ifMatch?: string): Promise<RemotePutResult> {
    const headers = this.baseHeaders({ 'Content-Type': 'application/json; charset=utf-8' });
    if (ifMatch) {
      headers['If-Match'] = ifMatch;
    }
    const res = await this.http.request({
      method: 'PUT',
      url: this.buildUrl(`${this.rootPrefix}/notes/${encodeURIComponent(note.id)}.json`),
      headers,
      body: JSON.stringify(note, null, 2),
    });
    if (res.status === 412) {
      throw new Error(`PRECONDITION_FAILED:note:${note.id}`);
    }
    if (!res.ok) {
      throw new Error(`Failed to upload note "${note.id}" (HTTP ${res.status}).`);
    }
    return res.headers.etag ? { etag: res.headers.etag } : {};
  }

  async listStarDictPackNames(): Promise<string[]> {
    const entries = await this.propfind(this.stardictPrefix);
    return entries.filter((e) => e.isCollection && e.name.length > 0).map((e) => e.name).sort();
  }

  async listStarDictPackFiles(packName: string): Promise<RemoteEntry[]> {
    const entries = await this.propfind(`${this.stardictPrefix}/${encodeURIComponent(packName)}`);
    return entries.filter((e) => !e.isCollection && e.name.length > 0);
  }

  async downloadStarDictFile(packName: string, fileName: string): Promise<Uint8Array> {
    const url = this.buildUrl(
      `${this.stardictPrefix}/${encodeURIComponent(packName)}/${encodeURIComponent(fileName)}`,
    );
    const res = await this.http.request({
      method: 'GET',
      url,
      headers: this.baseHeaders(),
    });
    if (!res.ok) {
      throw new Error(`Failed to download StarDict file "${fileName}" (HTTP ${res.status}).`);
    }
    return new Uint8Array(await res.arrayBuffer());
  }
}
