import type { DictionaryLookupResult, DictionaryProvider, LanguageCode } from '../models';

export interface ProviderLookupError {
  providerId: string;
  providerName: string;
  message: string;
}

export interface RegistryLookupResponse {
  results: DictionaryLookupResult[];
  errors: ProviderLookupError[];
}

/**
 * Pluggable DictionaryProvider registry (DEC-015).
 * Runs all matching providers in parallel and isolates individual provider errors.
 */
export class DictionaryProviderRegistry {
  private readonly providers = new Map<string, DictionaryProvider>();

  register(provider: DictionaryProvider): void {
    this.providers.set(provider.id, provider);
  }

  unregister(providerId: string): void {
    this.providers.delete(providerId);
  }

  listProviders(): DictionaryProvider[] {
    return Array.from(this.providers.values());
  }

  listForLanguage(language: LanguageCode): DictionaryProvider[] {
    return this.listProviders().filter((provider) => provider.supportsLanguage(language));
  }

  async lookupAll(term: string, language: LanguageCode): Promise<RegistryLookupResponse> {
    const trimmed = term.trim();
    if (!trimmed) {
      return { results: [], errors: [] };
    }

    const active = this.listForLanguage(language);
    const settled = await Promise.all(
      active.map(async (provider) => {
        try {
          const items = await provider.lookup(trimmed, language);
          return { provider, items, error: null as string | null };
        } catch (err) {
          return {
            provider,
            items: [] as DictionaryLookupResult[],
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }),
    );

    const results: DictionaryLookupResult[] = [];
    const errors: ProviderLookupError[] = [];

    for (const outcome of settled) {
      results.push(...outcome.items);
      if (outcome.error !== null) {
        errors.push({
          providerId: outcome.provider.id,
          providerName: outcome.provider.name,
          message: outcome.error,
        });
      }
    }

    return { results, errors };
  }
}
