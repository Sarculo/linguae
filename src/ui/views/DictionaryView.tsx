import { useEffect, useMemo, useState } from 'react';
import type { DictionaryLookupResult } from '../../core';
import { DictionaryLookupDrawer } from '../components/DictionaryLookupDrawer';
import { useApp } from '../state/AppContext';
import { ConflictsView } from './ConflictsView';
import styles from './DictionaryView.module.css';

export interface DictionaryViewProps {
  initialSubTab?: 'entries' | 'conflicts';
}

export function DictionaryView({ initialSubTab = 'entries' }: DictionaryViewProps) {
  const { dictionaries, conflicts, texts, upsertDictionaryEntry, deleteDictionaryEntry } = useApp();
  const [subTab, setSubTab] = useState<'entries' | 'conflicts'>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const availableLanguages = useMemo(() => {
    const set = new Set<string>([
      ...Object.keys(dictionaries),
      ...texts.map((t) => t.language),
      ...conflicts.map((c) => c.language),
    ]);
    if (set.size === 0) {
      set.add('de');
    }
    return Array.from(set).sort();
  }, [conflicts, dictionaries, texts]);

  const [language, setLanguage] = useState<string>(availableLanguages[0] ?? 'de');
  const [customLang, setCustomLang] = useState('');
  const [search, setSearch] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [isNew, setIsNew] = useState(false);
  const [showLookup, setShowLookup] = useState(false);

  const [editHeadword, setEditHeadword] = useState('');
  const [editExplanation, setEditExplanation] = useState('');
  const [editDetails, setEditDetails] = useState('');

  useEffect(() => {
    if (!availableLanguages.includes(language) && availableLanguages[0]) {
      setLanguage(availableLanguages[0]);
    }
  }, [availableLanguages, language]);

  const activeDict = dictionaries[language];
  const activeEntries = useMemo(() => {
    if (!activeDict) {
      return [];
    }
    const q = search.trim().toLowerCase();
    return Object.entries(activeDict.entries)
      .filter(([, entry]) => !entry.deletedAt)
      .filter(([key, entry]) => {
        if (!q) {
          return true;
        }
        return (
          key.includes(q) ||
          entry.headword.toLowerCase().includes(q) ||
          entry.explanation.toLowerCase().includes(q) ||
          (entry.details ?? '').toLowerCase().includes(q)
        );
      })
      .sort(([, a], [, b]) => a.headword.localeCompare(b.headword, language));
  }, [activeDict, language, search]);

  const selectedEntry = selectedKey ? activeDict?.entries[selectedKey] : undefined;
  const effectiveSelected =
    selectedEntry && !selectedEntry.deletedAt
      ? { key: selectedKey!, entry: selectedEntry }
      : activeEntries[0]
        ? { key: activeEntries[0][0], entry: activeEntries[0][1] }
        : null;

  const linkedCount = useMemo(() => {
    if (!effectiveSelected) {
      return 0;
    }
    let count = 0;
    for (const doc of texts) {
      if (doc.language !== language) {
        continue;
      }
      for (const ann of Object.values(doc.annotations)) {
        if (ann.lemma === effectiveSelected.key) {
          count++;
        }
      }
    }
    return count;
  }, [effectiveSelected, language, texts]);

  const beginNew = () => {
    setIsNew(true);
    setEditing(true);
    setShowLookup(false);
    setEditHeadword('');
    setEditExplanation('');
    setEditDetails('');
  };

  const beginEdit = () => {
    if (!effectiveSelected) {
      return;
    }
    setIsNew(false);
    setEditing(true);
    setShowLookup(false);
    setEditHeadword(effectiveSelected.entry.headword);
    setEditExplanation(effectiveSelected.entry.explanation);
    setEditDetails(effectiveSelected.entry.details ?? '');
  };

  const handleSave = async () => {
    if (!editHeadword.trim() || !editExplanation.trim()) {
      return;
    }
    await upsertDictionaryEntry({
      language,
      headword: editHeadword,
      explanation: editExplanation,
      details: editDetails,
      previousKey: isNew ? undefined : effectiveSelected?.key,
    });
    setEditing(false);
    setIsNew(false);
    setShowLookup(false);
  };

  const handleLookupInsert = (res: DictionaryLookupResult) => {
    setEditExplanation(res.definition);
    if (!editHeadword.trim()) {
      setEditHeadword(res.headword);
    }
    setShowLookup(false);
  };

  const handleLookupAppendDetails = (res: DictionaryLookupResult) => {
    const snippet = [res.providerName, res.partOfSpeech, res.extra ?? res.definition]
      .filter(Boolean)
      .join(' — ');
    setEditDetails((prev) => (prev.trim() ? `${prev.trim()}\n\n${snippet}` : snippet));
    setShowLookup(false);
  };

  return (
    <section className={styles.container}>
      <div className={styles.header}>
        <h1 className={styles.title}>Personal Dictionary</h1>
        <button type="button" className={styles.primaryBtn} onClick={beginNew}>
          New entry
        </button>
      </div>

      <div className={styles.subTabs}>
        <button
          type="button"
          className={`${styles.subTab} ${subTab === 'entries' ? styles.subTabActive : ''}`}
          onClick={() => setSubTab('entries')}
        >
          Entries
        </button>
        <button
          type="button"
          className={`${styles.subTab} ${subTab === 'conflicts' ? styles.subTabActive : ''}`}
          onClick={() => setSubTab('conflicts')}
        >
          Conflicts
          {conflicts.length > 0 && <span className={styles.badge}>{conflicts.length}</span>}
        </button>
      </div>

      {subTab === 'conflicts' ? (
        <ConflictsView />
      ) : (
        <>
          <div className={styles.toolbar}>
            <select
              className={styles.select}
              aria-label="Dictionary language"
              value={language}
              onChange={(e) => {
                setLanguage(e.target.value);
                setSelectedKey(null);
                setEditing(false);
              }}
            >
              {availableLanguages.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>

            <div className={styles.newLangRow}>
              <input
                type="text"
                className={styles.input}
                style={{ width: '96px' }}
                placeholder="Add lang"
                aria-label="Add language code"
                value={customLang}
                onChange={(e) => setCustomLang(e.target.value)}
              />
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => {
                  const code = customLang.trim().toLowerCase();
                  if (code) {
                    setLanguage(code);
                    setCustomLang('');
                    setSelectedKey(null);
                  }
                }}
              >
                Open
              </button>
            </div>

            <input
              type="search"
              className={styles.searchInput}
              placeholder="Search headword, Explanation, or Details…"
              aria-label="Search Personal Dictionary"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className={styles.layout}>
            <div className={styles.listPanel}>
              {activeEntries.length === 0 ? (
                <div className={styles.empty}>
                  No entries in <code>{language}</code> yet.
                </div>
              ) : (
                activeEntries.map(([key, entry]) => (
                  <button
                    key={key}
                    type="button"
                    className={`${styles.listRow} ${
                      effectiveSelected?.key === key && !isNew ? styles.listRowActive : ''
                    }`}
                    onClick={() => {
                      setSelectedKey(key);
                      setEditing(false);
                      setIsNew(false);
                      setShowLookup(false);
                    }}
                  >
                    <span className={styles.rowWord}>{entry.headword}</span>
                    <span className={styles.rowSnippet}>{entry.explanation}</span>
                  </button>
                ))
              )}
            </div>

            <div className={styles.detailPanel}>
              {editing ? (
                <div>
                  <h2 className={styles.entryWord}>{isNew ? 'New entry' : 'Edit entry'}</h2>
                  <div className={styles.section}>
                    <label className={styles.label} htmlFor="dict-headword">
                      Headword
                    </label>
                    <input
                      id="dict-headword"
                      type="text"
                      className={styles.input}
                      value={editHeadword}
                      onChange={(e) => setEditHeadword(e.target.value)}
                    />
                  </div>
                  <div className={styles.section}>
                    <label className={styles.label} htmlFor="dict-explanation">
                      Explanation
                    </label>
                    <textarea
                      id="dict-explanation"
                      className={styles.textarea}
                      value={editExplanation}
                      onChange={(e) => setEditExplanation(e.target.value)}
                    />
                  </div>
                  <div className={styles.section}>
                    <label className={styles.label} htmlFor="dict-details">
                      Details
                    </label>
                    <textarea
                      id="dict-details"
                      className={styles.textarea}
                      value={editDetails}
                      onChange={(e) => setEditDetails(e.target.value)}
                      placeholder="IPA, part of speech, morphology, examples, notes…"
                    />
                  </div>

                  {showLookup && (
                    <DictionaryLookupDrawer
                      initialTerm={editHeadword}
                      language={language}
                      onInsertExplanation={handleLookupInsert}
                      onAppendDetails={handleLookupAppendDetails}
                      onClose={() => setShowLookup(false)}
                    />
                  )}

                  <div className={styles.actions}>
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      onClick={() => void handleSave()}
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => {
                        setEditing(false);
                        setIsNew(false);
                        setShowLookup(false);
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => setShowLookup((prev) => !prev)}
                    >
                      Import explanation from…
                    </button>
                  </div>
                </div>
              ) : effectiveSelected ? (
                <div>
                  <h2 className={styles.entryWord}>{effectiveSelected.entry.headword}</h2>
                  <div className={styles.section}>
                    <div className={styles.label}>Explanation</div>
                    <p className={styles.value}>{effectiveSelected.entry.explanation}</p>
                  </div>
                  <div className={styles.section}>
                    <div className={styles.label}>Details</div>
                    {effectiveSelected.entry.details ? (
                      <p className={styles.value}>{effectiveSelected.entry.details}</p>
                    ) : (
                      <p className={styles.value} style={{ color: 'var(--ink-muted)', fontStyle: 'italic' }}>
                        No details recorded.
                      </p>
                    )}
                  </div>
                  <div className={styles.meta}>
                    Linked in {linkedCount} {linkedCount === 1 ? 'note' : 'notes'} · Updated{' '}
                    {new Date(effectiveSelected.entry.updatedAt).toLocaleString()}
                  </div>
                  <div className={styles.actions}>
                    <button type="button" className={styles.primaryBtn} onClick={beginEdit}>
                      Edit
                    </button>
                    <button
                      type="button"
                      className={styles.dangerBtn}
                      onClick={() => {
                        void deleteDictionaryEntry(language, effectiveSelected.key);
                        setSelectedKey(null);
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ) : (
                <div className={styles.empty}>
                  Select an entry or click <strong>New entry</strong> to add one.
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
