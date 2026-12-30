import { gzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  DictionaryProviderRegistry,
  StarDictProvider,
  StarDictReader,
  WiktionaryProvider,
} from '../../src/core';
import type { PlatformHttp } from '../../src/platform';

function buildSyntheticStarDict(entries: { word: string; def: string }[]): {
  ifoText: string;
  idxBytes: Uint8Array;
  dictDzBytes: Uint8Array;
} {
  const encoder = new TextEncoder();
  const dictParts: Uint8Array[] = [];
  const idxParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const defBytes = encoder.encode(entry.def);
    dictParts.push(defBytes);

    const wordBytes = encoder.encode(entry.word);
    const meta = new Uint8Array(9);
    const view = new DataView(meta.buffer);
    meta[0] = 0; // null terminator
    view.setUint32(1, offset, false);
    view.setUint32(5, defBytes.length, false);

    const row = new Uint8Array(wordBytes.length + meta.length);
    row.set(wordBytes, 0);
    row.set(meta, wordBytes.length);
    idxParts.push(row);

    offset += defBytes.length;
  }

  const totalDict = dictParts.reduce((s, p) => s + p.length, 0);
  const rawDict = new Uint8Array(totalDict);
  let dp = 0;
  for (const p of dictParts) {
    rawDict.set(p, dp);
    dp += p.length;
  }

  const totalIdx = idxParts.reduce((s, p) => s + p.length, 0);
  const idxBytes = new Uint8Array(totalIdx);
  let ip = 0;
  for (const p of idxParts) {
    idxBytes.set(p, ip);
    ip += p.length;
  }

  const ifoText = `StarDict's dict ifo file
version=2.4.2
bookname=Synthetic DE-EN
wordcount=${entries.length}
idxfilesize=${idxBytes.length}
sametypesequence=h
`;

  return {
    ifoText,
    idxBytes,
    dictDzBytes: gzipSync(rawDict),
  };
}

describe('WiktionaryProvider', () => {
  it('parses REST v1 definitions, strips HTML, and falls back to lowercase on 404', async () => {
    const calls: string[] = [];
    const http: PlatformHttp = {
      async request(req) {
        calls.push(req.url);
        if (req.url.endsWith('/Gehen')) {
          return {
            status: 404,
            ok: false,
            headers: {},
            text: async () => '',
            arrayBuffer: async () => new ArrayBuffer(0),
          };
        }
        const payload = {
          de: [
            {
              partOfSpeech: 'Verb',
              definitions: [
                {
                  definition: 'to <a href="/wiki/go">go</a>; to walk &amp; travel',
                  examples: ['Wir <i>gehen</i> nach Hause.'],
                },
              ],
            },
          ],
        };
        return {
          status: 200,
          ok: true,
          headers: {},
          text: async () => JSON.stringify(payload),
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      },
    };

    const provider = new WiktionaryProvider(http);
    const results = await provider.lookup('Gehen', 'de');

    expect(calls).toHaveLength(2);
    expect(results).toEqual([
      {
        providerId: 'wiktionary',
        providerName: 'Wiktionary',
        headword: 'gehen',
        partOfSpeech: 'Verb',
        definition: 'to go; to walk & travel',
        extra: 'Examples:\n- Wir gehen nach Hause.',
      },
    ]);
  });
});

describe('StarDict parser & provider', () => {
  it('reads .ifo, .idx, and gzip-compressed .dict.dz and strips HTML markup', async () => {
    const synth = buildSyntheticStarDict([
      { word: 'Gift', def: '<b>n.</b> poison; toxin' },
      { word: 'gehen', def: '<i>v.</i> to go; to walk' },
    ]);

    const reader = new StarDictReader(synth.ifoText, synth.idxBytes, synth.dictDzBytes);
    expect(reader.wordCount).toBe(2);
    expect(reader.lookup('Gift')).toEqual([{ word: 'Gift', definition: 'n. poison; toxin' }]);
    expect(reader.lookup('GEHEN')).toEqual([{ word: 'gehen', definition: 'v. to go; to walk' }]);

    const provider = new StarDictProvider({
      name: 'de-en',
      language: 'de',
      bookname: 'Synthetic DE-EN',
      ifoText: synth.ifoText,
      idxBytes: synth.idxBytes,
      dictBytes: synth.dictDzBytes,
      isDictDz: true,
      isIdxGz: false,
      cachedAt: '2026-12-30T10:00:00.000Z',
      byteSize: synth.idxBytes.length + synth.dictDzBytes.length,
    });

    const registry = new DictionaryProviderRegistry();
    registry.register(provider);
    registry.register({
      id: 'broken',
      name: 'Broken Provider',
      isOffline: false,
      supportsLanguage: () => true,
      lookup: async () => {
        throw new Error('offline');
      },
    });

    const combined = await registry.lookupAll('Gift', 'de');
    expect(combined.results).toEqual([
      {
        providerId: 'stardict:de-en',
        providerName: 'Synthetic DE-EN',
        headword: 'Gift',
        definition: 'n. poison; toxin',
      },
    ]);
    expect(combined.errors).toEqual([
      { providerId: 'broken', providerName: 'Broken Provider', message: 'offline' },
    ]);
  });
});
