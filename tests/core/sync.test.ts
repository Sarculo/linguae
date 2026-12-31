import { describe, expect, it } from 'vitest';
import {
  parseMultistatusXml,
  runSync,
  WebDavSyncBackend,
  type DictionaryFile,
  type NoteItem,
  type TextDocument,
} from '../../src/core';
import { MemoryStorage, type PlatformHttp, type PlatformHttpRequest, type PlatformHttpResponse } from '../../src/platform';

interface FakeFile {
  body: string | Uint8Array;
  etag: string;
}

class FakeWebDavServer implements PlatformHttp {
  readonly files = new Map<string, FakeFile>();
  readonly collections = new Set<string>();
  readonly requestBodies: string[] = [];
  private etagSeq = 1;

  private nextEtag(): string {
    return `"etag-${this.etagSeq++}"`;
  }

  private normalizePath(url: string): string {
    return new URL(url).pathname;
  }

  seedJson(path: string, data: unknown): string {
    const etag = this.nextEtag();
    this.files.set(path, { body: JSON.stringify(data), etag });
    return etag;
  }

  async request(req: PlatformHttpRequest): Promise<PlatformHttpResponse> {
    const path = this.normalizePath(req.url);
    const bodyText =
      typeof req.body === 'string'
        ? req.body
        : req.body
          ? new TextDecoder().decode(req.body)
          : '';
    if (bodyText) {
      this.requestBodies.push(bodyText);
    }

    const okResp = (status: number, text = '', headers: Record<string, string> = {}): PlatformHttpResponse => ({
      status,
      ok: status >= 200 && status < 300,
      headers,
      text: async () => text,
      arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer,
    });

    if (req.method === 'MKCOL') {
      this.collections.add(path.replace(/\/+$/, ''));
      return okResp(201);
    }

    if (req.method === 'PROPFIND') {
      const prefix = path.replace(/\/+$/, '') + '/';
      const items: string[] = [];
      items.push(`<D:response><D:href>${path}</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop></D:propstat></D:response>`);

      for (const [filePath, file] of this.files.entries()) {
        if (filePath.startsWith(prefix) && !filePath.slice(prefix.length).includes('/')) {
          items.push(
            `<D:response><D:href>${filePath}</D:href><D:propstat><D:prop><D:getetag>${file.etag}</D:getetag></D:prop></D:propstat></D:response>`,
          );
        }
      }
      const xml = `<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">${items.join('')}</D:multistatus>`;
      return okResp(207, xml);
    }

    if (req.method === 'GET') {
      const file = this.files.get(path);
      if (!file) {
        return okResp(404);
      }
      const content = typeof file.body === 'string' ? file.body : new TextDecoder().decode(file.body);
      return okResp(200, content, { etag: file.etag });
    }

    if (req.method === 'PUT') {
      const existing = this.files.get(path);
      const ifMatch = req.headers?.['If-Match'];
      if (ifMatch && existing && existing.etag !== ifMatch) {
        return okResp(412);
      }
      const etag = this.nextEtag();
      this.files.set(path, { body: bodyText, etag });
      return okResp(existing ? 204 : 201, '', { etag });
    }

    return okResp(405);
  }
}

describe('WebDAV XML multistatus parser', () => {
  it('parses D:, d:, and unprefixed multistatus XML', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:">
  <d:response>
    <d:href>/linguae/texts/</d:href>
    <d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat>
  </d:response>
  <response>
    <href>/linguae/texts/abc%201.json</href>
    <propstat><prop><getetag>"v1"</getetag><getcontentlength>42</getcontentlength></prop></propstat>
  </response>
</d:multistatus>`;

    const entries = parseMultistatusXml(xml);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ name: 'texts', isCollection: true });
    expect(entries[1]).toMatchObject({
      name: 'abc 1.json',
      isCollection: false,
      etag: '"v1"',
      contentLength: 42,
    });
  });
});

describe('WebDAV sync engine (DEC-017)', () => {
  it('pulls remote-only, pushes local-only, merges dicts, preserves concurrent text copies, and NEVER syncs LocalConflicts', async () => {
    const server = new FakeWebDavServer();
    const storage = new MemoryStorage();

    // Seed remote-only text and local-only text
    const remoteOnlyText: TextDocument = {
      schemaVersion: 1,
      id: 'remote-1',
      title: 'Remote Story',
      language: 'fr',
      bodyMarkup: 'Bonjour le monde.',
      annotations: {},
      createdAt: '2026-12-30T08:00:00.000Z',
      updatedAt: '2026-12-30T08:00:00.000Z',
      deletedAt: null,
    };
    server.seedJson('/linguae/texts/remote-1.json', remoteOnlyText);

    const localOnlyText: TextDocument = {
      schemaVersion: 1,
      id: 'local-1',
      title: 'Local Story',
      language: 'de',
      bodyMarkup: 'Guten Tag.',
      annotations: {},
      createdAt: '2026-12-30T09:00:00.000Z',
      updatedAt: '2026-12-30T09:00:00.000Z',
      deletedAt: null,
    };
    await storage.putText(localOnlyText, { markDirty: true });

    // Seed concurrent edit on shared text
    const sharedRemote: TextDocument = {
      schemaVersion: 1,
      id: 'shared-1',
      title: 'Shared Story',
      language: 'de',
      bodyMarkup: 'Remote edit version.',
      annotations: {},
      createdAt: '2026-12-30T08:00:00.000Z',
      updatedAt: '2026-12-30T11:00:00.000Z',
      deletedAt: null,
    };
    const oldEtag = '"etag-old"';
    server.seedJson('/linguae/texts/shared-1.json', sharedRemote);

    const sharedLocal: TextDocument = {
      ...sharedRemote,
      bodyMarkup: 'Local edit version.',
      updatedAt: '2026-12-30T11:05:00.000Z',
    };
    await storage.putText(sharedLocal, { markDirty: true });
    await storage.putTextSyncRecord({ id: 'shared-1', etag: oldEtag, dirty: true });

    // Seed dictionaries with different timestamps
    const remoteDict: DictionaryFile = {
      schemaVersion: 1,
      language: 'de',
      updatedAt: '2026-12-30T11:00:00.000Z',
      entries: {
        gehen: {
          headword: 'gehen',
          explanation: 'to go (remote newer)',
          createdAt: '2026-12-30T08:00:00.000Z',
          updatedAt: '2026-12-30T11:00:00.000Z',
          deletedAt: null,
        },
        alt: {
          headword: 'alt',
          explanation: 'old',
          createdAt: '2026-12-30T08:00:00.000Z',
          updatedAt: '2026-12-30T11:00:00.000Z',
          deletedAt: '2026-12-30T11:00:00.000Z',
        },
      },
    };
    server.seedJson('/linguae/dictionaries/de.json', remoteDict);

    const localDict: DictionaryFile = {
      schemaVersion: 1,
      language: 'de',
      updatedAt: '2026-12-30T10:00:00.000Z',
      entries: {
        gehen: {
          headword: 'gehen',
          explanation: 'to go (local older)',
          createdAt: '2026-12-30T08:00:00.000Z',
          updatedAt: '2026-12-30T09:00:00.000Z',
          deletedAt: null,
        },
        localword: {
          headword: 'localword',
          explanation: 'only local',
          createdAt: '2026-12-30T10:00:00.000Z',
          updatedAt: '2026-12-30T10:00:00.000Z',
          deletedAt: null,
        },
      },
    };
    await storage.putDictionary(localDict, { markDirty: true });

    // Seed remote-only note and local-only note
    const remoteNote: NoteItem = {
      schemaVersion: 1,
      id: 'note-remote',
      header: 'Remote Grammar Note',
      content: 'Details from device B.',
      createdAt: '2026-12-30T08:00:00.000Z',
      updatedAt: '2026-12-30T08:00:00.000Z',
      deletedAt: null,
    };
    server.seedJson('/linguae/notes/note-remote.json', remoteNote);

    const localNote: NoteItem = {
      schemaVersion: 1,
      id: 'note-local',
      header: 'Local Reading Note',
      content: 'Remember chapter 2.',
      createdAt: '2026-12-30T09:00:00.000Z',
      updatedAt: '2026-12-30T09:00:00.000Z',
      deletedAt: null,
    };
    await storage.putNote(localNote, { markDirty: true });

    // Seed a STRICTLY LOCAL-ONLY conflict
    await storage.addConflicts([
      {
        id: 'secret-local-conflict',
        language: 'de',
        normalizedHeadword: 'gehen',
        displayHeadword: 'gehen',
        existingExplanation: 'to go',
        incomingExplanation: 'SECRET_CONFLICT_PAYLOAD_NEVER_SYNC',
        sourceLabel: 'ai.linguae.md',
        detectedAt: '2026-12-30T11:10:00.000Z',
      },
    ]);

    const backend = new WebDavSyncBackend(server, {
      baseUrl: 'https://dav.example.test',
      rootPath: '/linguae/',
      username: 'alice',
      password: 'secret',
    });

    const report = await runSync(storage, backend, {
      now: '2026-12-30T12:00:00.000Z',
      generateId: () => 'shared-1-copy',
    });

    expect(report.errors).toEqual([]);
    expect(report.textsPulled).toBe(2); // remote-1 + shared-1 remote
    expect(report.textsPushed).toBe(2); // local-1 + shared-1-copy
    expect(report.textConflictCopies).toBe(1);
    expect(report.dictionariesMerged).toBe(1);
    expect(report.dictionariesPushed).toBe(1);
    expect(report.notesPulled).toBe(1);
    expect(report.notesPushed).toBe(1);
    expect((await storage.getNote('note-remote'))?.header).toBe('Remote Grammar Note');
    expect(server.files.has('/linguae/notes/note-local.json')).toBe(true);

    // Both concurrent versions preserved
    expect((await storage.getText('shared-1'))?.bodyMarkup).toBe('Remote edit version.');
    expect((await storage.getText('shared-1-copy'))?.title).toBe('Shared Story (conflict copy)');
    expect((await storage.getText('shared-1-copy'))?.bodyMarkup).toBe('Local edit version.');

    // Dictionary merged with tombstone preserved
    const mergedDe = await storage.getDictionary('de');
    expect(mergedDe?.entries.gehen?.explanation).toBe('to go (remote newer)');
    expect(mergedDe?.entries.localword?.explanation).toBe('only local');
    expect(mergedDe?.entries.alt?.deletedAt).toBe('2026-12-30T11:00:00.000Z');

    // CRITICAL: local-only conflict NEVER left the device
    expect((await storage.listConflicts())).toHaveLength(1);
    const allOutbound = server.requestBodies.join('\n');
    expect(allOutbound).not.toContain('SECRET_CONFLICT_PAYLOAD_NEVER_SYNC');
    expect(allOutbound).not.toContain('secret-local-conflict');
  });

  it('refuses unknown future schemaVersion > 1 cleanly', async () => {
    const server = new FakeWebDavServer();
    server.seedJson('/linguae/texts/future.json', { schemaVersion: 99, id: 'future' });
    const backend = new WebDavSyncBackend(server, { baseUrl: 'https://dav.example.test' });
    await expect(backend.getText('future')).rejects.toThrow(/schemaVersion 99/i);
  });
});
