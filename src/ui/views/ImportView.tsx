import { useState } from 'react';
import { useApp, type DictImportOutcome, type TextImportOutcome } from '../state/AppContext';
import styles from './ImportView.module.css';

export interface ImportViewProps {
  onOpenText: (id: string) => void;
  onOpenConflicts: () => void;
}

export function ImportView({ onOpenText, onOpenConflicts }: ImportViewProps) {
  const { importAnnotatedText, importDictionaryBatch } = useApp();
  const [mode, setMode] = useState<'text' | 'dict'>('text');
  const [sourceLabel, setSourceLabel] = useState('');
  const [raw, setRaw] = useState('');
  const [importing, setImporting] = useState(false);
  const [textOutcome, setTextOutcome] = useState<TextImportOutcome | null>(null);
  const [dictOutcome, setDictOutcome] = useState<DictImportOutcome | null>(null);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }
    setSourceLabel(file.name);
    setRaw(await file.text());
    if (file.name.endsWith('.yaml') || file.name.endsWith('.yml') || file.name.endsWith('.json')) {
      setMode('dict');
    } else if (file.name.endsWith('.md')) {
      setMode('text');
    }
  };

  const handleImport = async () => {
    if (!raw.trim()) {
      return;
    }
    setImporting(true);
    setTextOutcome(null);
    setDictOutcome(null);
    try {
      if (mode === 'text') {
        const res = await importAnnotatedText(raw, sourceLabel.trim() || 'pasted.linguae.md');
        setTextOutcome(res);
      } else {
        const res = await importDictionaryBatch(
          raw,
          sourceLabel.trim() || 'pasted.linguae-dict.yaml',
          'auto',
        );
        setDictOutcome(res);
      }
    } finally {
      setImporting(false);
    }
  };

  const activeOutcome = mode === 'text' ? textOutcome : dictOutcome;

  return (
    <section className={styles.container}>
      <h1 className={styles.title}>Import</h1>
      <p className={styles.subtitle}>
        Import AI-authored annotated texts (<code>.linguae.md</code>) or Personal Dictionary
        batches (<code>.linguae-dict.yaml</code> / <code>.json</code>). Missing entries are added
        automatically; differing <strong>Explanation</strong> values never overwrite existing ones
        and appear as local-only conflicts.
      </p>

      <div className={styles.tabs}>
        <button
          type="button"
          className={`${styles.tabBtn} ${mode === 'text' ? styles.tabActive : ''}`}
          onClick={() => {
            setMode('text');
            setTextOutcome(null);
            setDictOutcome(null);
          }}
        >
          Annotated text (.linguae.md)
        </button>
        <button
          type="button"
          className={`${styles.tabBtn} ${mode === 'dict' ? styles.tabActive : ''}`}
          onClick={() => {
            setMode('dict');
            setTextOutcome(null);
            setDictOutcome(null);
          }}
        >
          Personal Dictionary batch (.yaml / .json)
        </button>
      </div>

      <div className={styles.card}>
        <div className={styles.row}>
          <label>
            <span className={styles.label}>Choose file (optional)</span>
            <input type="file" accept=".md,.yaml,.yml,.json,.txt" onChange={(e) => void handleFile(e)} />
          </label>
          <div style={{ flex: 1, minWidth: '180px' }}>
            <label className={styles.label} htmlFor="import-source">
              Source label
            </label>
            <input
              id="import-source"
              type="text"
              className={styles.input}
              style={{ width: '100%' }}
              value={sourceLabel}
              onChange={(e) => setSourceLabel(e.target.value)}
              placeholder={mode === 'text' ? 'story.linguae.md' : 'vocab.linguae-dict.yaml'}
            />
          </div>
        </div>

        <label className={styles.label} htmlFor="import-raw">
          Paste contents
        </label>
        <textarea
          id="import-raw"
          className={styles.textarea}
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          placeholder={
            mode === 'text'
              ? '---\ntitle: Example\nlanguage: de\n---\n\nEr {{ging|1}}.\n\n---annotations---\n1:\n  lemma: gehen\n  here: Simple past\n  explanation: to go'
              : 'language: de\nentries:\n  - headword: gehen\n    explanation: to go; to walk'
          }
        />

        <div className={styles.row} style={{ marginBottom: 0 }}>
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={importing || !raw.trim()}
            onClick={() => void handleImport()}
          >
            {importing ? 'Importing…' : 'Import'}
          </button>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => {
              setRaw('');
              setSourceLabel('');
              setTextOutcome(null);
              setDictOutcome(null);
            }}
          >
            Clear
          </button>
        </div>
      </div>

      {activeOutcome && (
        <div
          className={`${styles.summary} ${
            activeOutcome.ok ? styles.summaryOk : styles.summaryErr
          }`}
        >
          <strong>{activeOutcome.ok ? 'Import completed' : 'Import failed'}</strong>

          {activeOutcome.ok && (
            <ul className={styles.summaryList}>
              {textOutcome?.document && (
                <li>
                  Added text: <strong>{textOutcome.document.title}</strong> (
                  {textOutcome.document.language})
                </li>
              )}
              {dictOutcome?.language && (
                <li>
                  Target language: <strong>{dictOutcome.language}</strong>
                </li>
              )}
              <li>New Personal Dictionary entries added: {activeOutcome.addedEntries}</li>
              <li>Existing entries with Details filled: {activeOutcome.detailsFilled}</li>
              <li>Unchanged existing entries: {activeOutcome.unchangedEntries}</li>
              <li>Local-only conflicts flagged: {activeOutcome.conflictsFlagged}</li>
            </ul>
          )}

          {activeOutcome.ok && (
            <div className={styles.row} style={{ marginTop: '0.75rem', marginBottom: 0 }}>
              {textOutcome?.document && (
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={() => onOpenText(textOutcome.document!.id)}
                >
                  Open text
                </button>
              )}
              {activeOutcome.conflictsFlagged > 0 && (
                <button type="button" className={styles.secondaryBtn} onClick={onOpenConflicts}>
                  Review local conflicts
                </button>
              )}
            </div>
          )}

          {activeOutcome.issues.length > 0 && (
            <div className={styles.issues}>
              {activeOutcome.issues.map((issue, idx) => (
                <div
                  key={idx}
                  className={issue.severity === 'error' ? styles.issueError : styles.issueWarning}
                >
                  [{issue.severity.toUpperCase()}] {issue.line ? `Line ${issue.line}: ` : ''}
                  {issue.message}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
