import { useCallback, useEffect, useState } from 'react';
import type { DictionaryLookupResult, LanguageCode } from '../../core';
import { useApp } from '../state/AppContext';
import styles from './DictionaryLookupDrawer.module.css';

export interface DictionaryLookupDrawerProps {
  initialTerm: string;
  language: LanguageCode;
  onInsertExplanation: (result: DictionaryLookupResult) => void;
  onAppendDetails?: (result: DictionaryLookupResult) => void;
  onClose: () => void;
}

export function DictionaryLookupDrawer({
  initialTerm,
  language,
  onInsertExplanation,
  onAppendDetails,
  onClose,
}: DictionaryLookupDrawerProps) {
  const { dictionaryRegistry } = useApp();
  const [term, setTerm] = useState(initialTerm);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [results, setResults] = useState<DictionaryLookupResult[]>([]);
  const [errors, setErrors] = useState<string[]>([]);

  const runLookup = useCallback(
    async (query: string) => {
      const cleaned = query.trim();
      if (!cleaned) {
        return;
      }
      setLoading(true);
      setHasSearched(true);
      try {
        const res = await dictionaryRegistry.lookupAll(cleaned, language);
        setResults(res.results);
        setErrors(res.errors.map((e) => `${e.providerName}: ${e.message}`));
      } finally {
        setLoading(false);
      }
    },
    [dictionaryRegistry, language],
  );

  useEffect(() => {
    setTerm(initialTerm);
    if (initialTerm.trim()) {
      void runLookup(initialTerm);
    }
  }, [initialTerm, runLookup]);

  const providers = dictionaryRegistry.listForLanguage(language);

  return (
    <div className={styles.drawer} role="region" aria-label="Dictionary lookup">
      <div className={styles.header}>
        <span className={styles.title}>Import Explanation From…</span>
        <button type="button" className={styles.closeBtn} onClick={onClose}>
          Close
        </button>
      </div>

      <div className={styles.searchRow}>
        <input
          type="text"
          className={styles.searchInput}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void runLookup(term);
            }
          }}
          placeholder="Search dictionary term…"
          aria-label="Dictionary search term"
        />
        <button
          type="button"
          className={styles.lookupBtn}
          disabled={loading}
          onClick={() => void runLookup(term)}
        >
          Look Up
        </button>
      </div>

      {providers.length === 0 && (
        <p className={styles.status}>
          No dictionary providers enabled for <code>{language}</code>. Enable Wiktionary or cache a
          StarDict pack in Settings.
        </p>
      )}

      {loading && <p className={styles.status}>Looking up “{term}”…</p>}

      {errors.map((err, i) => (
        <div key={i} className={styles.error}>
          {err}
        </div>
      ))}

      {!loading && hasSearched && results.length === 0 && errors.length === 0 && providers.length > 0 && (
        <p className={styles.status}>No entries found for “{term}”.</p>
      )}

      {results.length > 0 && (
        <div className={styles.list}>
          {results.map((item, idx) => (
            <div key={`${item.providerId}-${idx}`} className={styles.item}>
              <div className={styles.itemMeta}>
                <span className={styles.provider}>{item.providerName}</span>
                {item.partOfSpeech && <span>· {item.partOfSpeech}</span>}
                <span>· {item.headword}</span>
              </div>
              <p className={styles.def}>{item.definition}</p>
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.actionBtn}
                  onClick={() => onInsertExplanation(item)}
                >
                  Use as Explanation
                </button>
                {onAppendDetails && (item.extra || item.definition) && (
                  <button
                    type="button"
                    className={styles.actionBtn}
                    onClick={() => onAppendDetails(item)}
                  >
                    Append to Details
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
