import { gunzipSync } from 'fflate';

export interface StarDictIfo {
  bookname: string;
  wordcount: number;
  idxfilesize: number;
  idxoffsetbits: 32 | 64;
  sametypesequence?: string;
}

export interface StarDictIndexEntry {
  word: string;
  offset: number;
  size: number;
}

function isGzipBuffer(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

function readUint32BE(bytes: Uint8Array, pos: number): number {
  const b0 = bytes[pos] ?? 0;
  const b1 = bytes[pos + 1] ?? 0;
  const b2 = bytes[pos + 2] ?? 0;
  const b3 = bytes[pos + 3] ?? 0;
  return (b0 * 0x1000000) + ((b1 << 16) | (b2 << 8) | b3);
}

function readUint64BE(bytes: Uint8Array, pos: number): number {
  const high = readUint32BE(bytes, pos);
  const low = readUint32BE(bytes, pos + 4);
  return high * 0x100000000 + low;
}

/**
 * Parse a StarDict `.ifo` metadata file.
 */
export function parseStarDictIfo(ifoText: string): StarDictIfo {
  const normalized = ifoText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  const meta: Record<string, string> = {};

  for (const line of lines) {
    const eq = line.indexOf('=');
    if (eq === -1) {
      continue;
    }
    const key = line.slice(0, eq).trim().toLowerCase();
    const val = line.slice(eq + 1).trim();
    if (key) {
      meta[key] = val;
    }
  }

  const bookname = meta.bookname;
  if (!bookname) {
    throw new Error('StarDict .ifo file is missing required "bookname".');
  }

  const wordcount = meta.wordcount ? Number.parseInt(meta.wordcount, 10) : 0;
  const idxfilesize = meta.idxfilesize ? Number.parseInt(meta.idxfilesize, 10) : 0;
  const idxoffsetbits = meta.idxoffsetbits === '64' ? 64 : 32;

  const ifo: StarDictIfo = {
    bookname,
    wordcount: Number.isFinite(wordcount) ? wordcount : 0,
    idxfilesize: Number.isFinite(idxfilesize) ? idxfilesize : 0,
    idxoffsetbits,
  };
  if (meta.sametypesequence) {
    ifo.sametypesequence = meta.sametypesequence;
  }
  return ifo;
}

/**
 * Parse a StarDict `.idx` (or gzip-compressed `.idx.gz`) binary index.
 */
export function parseStarDictIdx(
  rawIdxBytes: Uint8Array,
  offsetBits: 32 | 64 = 32,
): StarDictIndexEntry[] {
  const idxBytes = isGzipBuffer(rawIdxBytes) ? gunzipSync(rawIdxBytes) : rawIdxBytes;
  const decoder = new TextDecoder('utf-8');
  const entries: StarDictIndexEntry[] = [];
  const offsetWidth = offsetBits === 64 ? 8 : 4;

  let pos = 0;
  const len = idxBytes.length;

  while (pos < len) {
    let nul = pos;
    while (nul < len && idxBytes[nul] !== 0) {
      nul++;
    }
    if (nul >= len) {
      break;
    }

    const word = decoder.decode(idxBytes.subarray(pos, nul));
    pos = nul + 1;

    if (pos + offsetWidth + 4 > len) {
      break;
    }

    const offset = offsetBits === 64 ? readUint64BE(idxBytes, pos) : readUint32BE(idxBytes, pos);
    pos += offsetWidth;
    const size = readUint32BE(idxBytes, pos);
    pos += 4;

    entries.push({ word, offset, size });
  }

  return entries;
}

function cleanMarkup(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Pure TypeScript StarDict reader supporting `.dict` and dictzip/gzip `.dict.dz`.
 */
export class StarDictReader {
  readonly ifo: StarDictIfo;
  private readonly entries: StarDictIndexEntry[];
  private readonly exactMap = new Map<string, StarDictIndexEntry[]>();
  private readonly lowerMap = new Map<string, StarDictIndexEntry[]>();
  private readonly dictBytes: Uint8Array;
  private readonly decoder = new TextDecoder('utf-8');

  constructor(ifoText: string, idxBytes: Uint8Array, rawDictBytes: Uint8Array) {
    this.ifo = parseStarDictIfo(ifoText);
    this.entries = parseStarDictIdx(idxBytes, this.ifo.idxoffsetbits);
    this.dictBytes = isGzipBuffer(rawDictBytes) ? gunzipSync(rawDictBytes) : rawDictBytes;

    for (const entry of this.entries) {
      const exactList = this.exactMap.get(entry.word);
      if (exactList) {
        exactList.push(entry);
      } else {
        this.exactMap.set(entry.word, [entry]);
      }

      const lowerKey = entry.word.toLowerCase();
      const lowerList = this.lowerMap.get(lowerKey);
      if (lowerList) {
        lowerList.push(entry);
      } else {
        this.lowerMap.set(lowerKey, [entry]);
      }
    }
  }

  get wordCount(): number {
    return this.entries.length;
  }

  private decodeEntryPayload(entry: StarDictIndexEntry): string {
    const slice = this.dictBytes.subarray(entry.offset, entry.offset + entry.size);
    const seq = this.ifo.sametypesequence;
    if (seq && seq.length > 0) {
      // Single text/html/xdxf/pango field covers the whole slice
      return cleanMarkup(this.decoder.decode(slice));
    }

    // Without sametypesequence: entries are [typeByte][data\0]...
    const parts: string[] = [];
    let pos = 0;
    while (pos < slice.length) {
      const typeByte = slice[pos];
      pos++;
      if (typeByte === undefined) {
        break;
      }
      const ch = String.fromCharCode(typeByte);
      // Lowercase types are null-terminated strings
      if (ch >= 'a' && ch <= 'z') {
        let end = pos;
        while (end < slice.length && slice[end] !== 0) {
          end++;
        }
        const text = cleanMarkup(this.decoder.decode(slice.subarray(pos, end)));
        if (text) {
          parts.push(text);
        }
        pos = end + 1;
      } else {
        // Uppercase types carry a 4-byte BE length prefix (skip binary payloads)
        if (pos + 4 > slice.length) {
          break;
        }
        const blockLen = readUint32BE(slice, pos);
        pos += 4 + blockLen;
      }
    }
    return parts.join('\n').trim();
  }

  lookup(term: string, maxResults = 5): { word: string; definition: string }[] {
    const trimmed = term.trim();
    if (!trimmed) {
      return [];
    }

    const matches =
      this.exactMap.get(trimmed) ?? this.lowerMap.get(trimmed.toLowerCase()) ?? [];

    const results: { word: string; definition: string }[] = [];
    for (const entry of matches) {
      const definition = this.decodeEntryPayload(entry);
      if (definition) {
        results.push({ word: entry.word, definition });
        if (results.length >= maxResults) {
          break;
        }
      }
    }
    return results;
  }
}
