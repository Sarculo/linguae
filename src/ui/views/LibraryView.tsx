import { useMemo, useState } from 'react';
import { useApp } from '../state/AppContext';
import styles from './LibraryView.module.css';

export interface LibraryViewProps {
  onOpenText: (id: string) => void;
  onGoImport: () => void;
}

export function LibraryView({ onOpenText, onGoImport }: LibraryViewProps) {
  const { texts, createText, deleteText, loadSampleText } = useApp();
  const [search, setSearch] = useState('');
  const [langFilter, setLangFilter] = useState('all');
  const [showCreate, setShowCreate] = useState(false);

  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState('de');
  const [body, setBody] = useState('');
  const [tagsText, setTagsText] = useState('');

  const languages = useMemo(() => {
    const set = new Set(texts.map((t) => t.language));
    return Array.from(set).sort();
  }, [texts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return texts.filter((t) => {
      if (langFilter !== 'all' && t.language !== langFilter) {
        return false;
      }
      if (!q) {
        return true;
      }
      return (
        t.title.toLowerCase().includes(q) ||
        (t.tags ?? []).some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [langFilter, search, texts]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !language.trim()) {
      return;
    }
    const tags = tagsText
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const created = await createText({
      title,
      language,
      bodyMarkup: body,
      tags,
    });
    setTitle('');
    setBody('');
    setTagsText('');
    setShowCreate(false);
    onOpenText(created.id);
  };

  const handleSample = async () => {
    const res = await loadSampleText();
    if (res.ok && res.document) {
      onOpenText(res.document.id);
    }
  };

  return (
    <section className={styles.container}>
      <div className={styles.header}>
        <h1 className={styles.title}>Texts</h1>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={onGoImport}
          >
            Import
          </button>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => setShowCreate((prev) => !prev)}
          >
            {showCreate ? 'Close' : 'New Text'}
          </button>
        </div>
      </div>

      {showCreate && (
        <form className={styles.createCard} onSubmit={(e) => void handleCreate(e)}>
          <div className={styles.formRow}>
            <div>
              <label className={styles.fieldLabel} htmlFor="new-text-title">
                Title
              </label>
              <input
                id="new-text-title"
                type="text"
                className={styles.input}
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Ein kurzer Spaziergang"
              />
            </div>
            <div>
              <label className={styles.fieldLabel} htmlFor="new-text-lang">
                Language Code
              </label>
              <input
                id="new-text-lang"
                type="text"
                className={styles.input}
                required
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                placeholder="de, fr, es, en…"
              />
            </div>
          </div>

          <label className={styles.fieldLabel} htmlFor="new-text-tags">
            Tags (Optional, Comma-Separated)
          </label>
          <input
            id="new-text-tags"
            type="text"
            className={styles.input}
            style={{ marginBottom: '0.75rem' }}
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="reading, news"
          />

          <label className={styles.fieldLabel} htmlFor="new-text-body">
            Text
          </label>
          <textarea
            id="new-text-body"
            className={styles.textarea}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Paste text here. Click any word while reading to look up or annotate."
          />

          <div className={styles.headerActions}>
            <button type="submit" className={styles.primaryBtn}>
              Create &amp; Read
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => setShowCreate(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {texts.length > 0 && (
        <div className={styles.controls}>
          <input
            type="search"
            className={styles.searchInput}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title or tag…"
            aria-label="Search texts"
          />
          <select
            className={styles.select}
            value={langFilter}
            onChange={(e) => setLangFilter(e.target.value)}
            aria-label="Filter by language"
          >
            <option value="all">All Languages</option>
            {languages.map((lang) => (
              <option key={lang} value={lang}>
                {lang}
              </option>
            ))}
          </select>
        </div>
      )}

      {texts.length === 0 ? (
        <div className={styles.empty}>
          <p style={{ margin: 0 }}>
            No texts yet. Create a blank text, import a <code>.linguae.md</code> file, or load a
            sample German story to try click-to-lookup right away.
          </p>
          <div className={styles.emptyActions}>
            <button type="button" className={styles.primaryBtn} onClick={() => void handleSample()}>
              Load Sample German Text
            </button>
            <button type="button" className={styles.secondaryBtn} onClick={onGoImport}>
              Import .linguae.md
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => setShowCreate(true)}
            >
              New Text
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className={styles.empty}>No texts match your filter.</div>
      ) : (
        <div className={styles.grid}>
          {filtered.map((doc) => {
            const annCount = Object.keys(doc.annotations).length;
            return (
              <article key={doc.id} className={styles.card}>
                <div className={styles.cardTop}>
                  <h2 className={styles.cardTitle}>{doc.title}</h2>
                  <span className={styles.langBadge}>{doc.language}</span>
                </div>
                <div className={styles.cardMeta}>
                  {annCount} {annCount === 1 ? 'note' : 'notes'} · Updated{' '}
                  {new Date(doc.updatedAt).toLocaleDateString()}
                </div>
                {doc.tags && doc.tags.length > 0 && (
                  <div className={styles.tags}>
                    {doc.tags.map((tag) => (
                      <span key={tag} className={styles.tag}>
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
                <div className={styles.cardActions}>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={() => onOpenText(doc.id)}
                  >
                    Read
                  </button>
                  <button
                    type="button"
                    className={styles.dangerBtn}
                    onClick={() => void deleteText(doc.id)}
                  >
                    Delete
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
