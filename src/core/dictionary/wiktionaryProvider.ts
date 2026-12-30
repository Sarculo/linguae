import type { PlatformHttp } from '../../platform/types';
import type { DictionaryLookupResult, DictionaryProvider, LanguageCode } from '../models';
import { normalizeLanguageCode } from './normalize';

interface WiktionaryDefinitionItem {
  definition?: string;
  examples?: string[];
}

interface WiktionarySection {
  partOfSpeech?: string;
  language?: string;
  definitions?: WiktionaryDefinitionItem[];
}

type WiktionaryResponse = Record<string, WiktionarySection[]>;

function stripHtmlAndDecode(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Built-in Wiktionary Online API provider (REST v1 definitions endpoint, DEC-015).
 * Lightweight supplement used on demand via "Import explanation from…".
 */
export class WiktionaryProvider implements DictionaryProvider {
  readonly id = 'wiktionary';
  readonly name = 'Wiktionary';
  readonly isOffline = false;

  constructor(
    private readonly http: PlatformHttp,
    private readonly maxResults = 8,
  ) {}

  supportsLanguage(language: LanguageCode): boolean {
    return normalizeLanguageCode(language).length > 0;
  }

  private async fetchPage(term: string): Promise<WiktionaryResponse | null> {
    const url = `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(term)}`;
    const res = await this.http.request({
      method: 'GET',
      url,
      headers: { Accept: 'application/json' },
    });
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`Wiktionary returned HTTP ${res.status}.`);
    }
    return JSON.parse(await res.text()) as WiktionaryResponse;
  }

  async lookup(term: string, language: LanguageCode): Promise<DictionaryLookupResult[]> {
    const trimmed = term.trim();
    if (!trimmed) {
      return [];
    }

    const langKey = normalizeLanguageCode(language);
    let data = await this.fetchPage(trimmed);
    let matchedHeadword = trimmed;

    if (!data) {
      const lower = trimmed.toLocaleLowerCase(langKey || 'und');
      if (lower !== trimmed) {
        data = await this.fetchPage(lower);
        matchedHeadword = lower;
      }
    }

    if (!data) {
      return [];
    }

    // REST v1 keys sections by ISO code (e.g., "de", "fr", "en")
    const baseLang = langKey.split('-')[0] ?? langKey;
    const sections = data[langKey] ?? data[baseLang] ?? [];
    const results: DictionaryLookupResult[] = [];

    for (const section of sections) {
      const pos = section.partOfSpeech?.trim();
      for (const def of section.definitions ?? []) {
        if (!def.definition) {
          continue;
        }
        const cleanDef = stripHtmlAndDecode(def.definition);
        if (!cleanDef) {
          continue;
        }
        const cleanExamples = (def.examples ?? [])
          .map(stripHtmlAndDecode)
          .filter((ex) => ex.length > 0);

        const item: DictionaryLookupResult = {
          providerId: this.id,
          providerName: this.name,
          headword: matchedHeadword,
          definition: cleanDef,
        };
        if (pos) {
          item.partOfSpeech = pos;
        }
        if (cleanExamples.length > 0) {
          item.extra = `Examples:\n${cleanExamples.map((ex) => `- ${ex}`).join('\n')}`;
        }
        results.push(item);
        if (results.length >= this.maxResults) {
          return results;
        }
      }
    }

    return results;
  }
}
