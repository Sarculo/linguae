import type { PlatformStorage, StarDictCachePack } from '../../platform/types';
import type { DictionaryLookupResult, DictionaryProvider, LanguageCode } from '../models';
import type { SyncBackend } from '../sync/types';
import { normalizeLanguageCode } from './normalize';
import { parseStarDictIfo, StarDictReader } from './stardictParser';

/**
 * Offline DictionaryProvider backed by a cached StarDict pack from WebDAV (DEC-015).
 */
export class StarDictProvider implements DictionaryProvider {
  readonly id: string;
  readonly name: string;
  readonly isOffline = true;
  private reader: StarDictReader | null = null;

  constructor(private readonly pack: StarDictCachePack) {
    this.id = `stardict:${pack.name}`;
    this.name = pack.bookname || pack.name;
  }

  supportsLanguage(language: LanguageCode): boolean {
    if (!this.pack.language) {
      return true;
    }
    return normalizeLanguageCode(this.pack.language) === normalizeLanguageCode(language);
  }

  private getReader(): StarDictReader {
    if (!this.reader) {
      this.reader = new StarDictReader(
        this.pack.ifoText,
        this.pack.idxBytes,
        this.pack.dictBytes,
      );
    }
    return this.reader;
  }

  async lookup(term: string, _language: LanguageCode): Promise<DictionaryLookupResult[]> {
    const reader = this.getReader();
    return reader.lookup(term).map((hit) => ({
      providerId: this.id,
      providerName: this.name,
      headword: hit.word,
      definition: hit.definition,
    }));
  }
}

/**
 * Download a StarDict dictionary directory (.ifo, .idx/.idx.gz, .dict/.dict.dz)
 * from the configured WebDAV stardict/ folder and store it in the local-only cache.
 */
export async function downloadStarDictPack(
  backend: SyncBackend,
  storage: PlatformStorage,
  packName: string,
  language?: LanguageCode,
  now: string = new Date().toISOString(),
): Promise<StarDictCachePack> {
  const files = await backend.listStarDictPackFiles(packName);
  const ifoFile = files.find((f) => f.name.toLowerCase().endsWith('.ifo'));
  const idxGzFile = files.find((f) => f.name.toLowerCase().endsWith('.idx.gz'));
  const idxFile = idxGzFile ?? files.find((f) => f.name.toLowerCase().endsWith('.idx'));
  const dictDzFile = files.find((f) => f.name.toLowerCase().endsWith('.dict.dz'));
  const dictFile = dictDzFile ?? files.find((f) => f.name.toLowerCase().endsWith('.dict'));

  if (!ifoFile || !idxFile || !dictFile) {
    throw new Error(
      `StarDict folder "${packName}" must contain .ifo, .idx (or .idx.gz), and .dict (or .dict.dz) files.`,
    );
  }

  const [ifoBytes, idxBytes, dictBytes] = await Promise.all([
    backend.downloadStarDictFile(packName, ifoFile.name),
    backend.downloadStarDictFile(packName, idxFile.name),
    backend.downloadStarDictFile(packName, dictFile.name),
  ]);

  const ifoText = new TextDecoder('utf-8').decode(ifoBytes);
  const ifo = parseStarDictIfo(ifoText);

  const pack: StarDictCachePack = {
    name: packName,
    bookname: ifo.bookname,
    ifoText,
    idxBytes,
    dictBytes,
    isDictDz: Boolean(dictDzFile),
    isIdxGz: Boolean(idxGzFile),
    cachedAt: now,
    byteSize: ifoBytes.byteLength + idxBytes.byteLength + dictBytes.byteLength,
  };
  if (language) {
    pack.language = normalizeLanguageCode(language);
  }

  await storage.putStarDictPack(pack);
  return pack;
}
