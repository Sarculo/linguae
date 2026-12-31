import { useRef, useState } from 'react';
import type { TextDocument, ValidationIssue } from '../../core';
import { useApp } from '../state/AppContext';
import styles from './ImportView.module.css';

export interface ImportViewProps {
  onOpenText: (id: string) => void;
  onOpenConflicts: () => void;
}

interface SelectedFileItem {
  id: string;
  name: string;
  size: number;
  lastModified: number;
  content: string;
}

interface BatchFileOutcome {
  sourceLabel: string;
  ok: boolean;
  document?: TextDocument;
  language?: string;
  addedEntries: number;
  detailsFilled: number;
  unchangedEntries: number;
  conflictsFlagged: number;
  notesAdded: number;
  notesUnchanged: number;
  issues: ValidationIssue[];
}

interface BatchSummary {
  ok: boolean;
  fileCount: number;
  succeededCount: number;
  failedCount: number;
  addedTexts: TextDocument[];
  addedEntries: number;
  detailsFilled: number;
  unchangedEntries: number;
  conflictsFlagged: number;
  notesAdded: number;
  notesUnchanged: number;
  outcomes: BatchFileOutcome[];
}

function summarizeOutcomes(outcomes: BatchFileOutcome[]): BatchSummary {
  const addedTexts: TextDocument[] = [];
  let addedEntries = 0;
  let detailsFilled = 0;
  let unchangedEntries = 0;
  let conflictsFlagged = 0;
  let notesAdded = 0;
  let notesUnchanged = 0;
  let succeededCount = 0;
  let failedCount = 0;

  for (const out of outcomes) {
    if (out.ok) {
      succeededCount++;
      if (out.document) {
        addedTexts.push(out.document);
      }
    } else {
      failedCount++;
    }
    addedEntries += out.addedEntries;
    detailsFilled += out.detailsFilled;
    unchangedEntries += out.unchangedEntries;
    conflictsFlagged += out.conflictsFlagged;
    notesAdded += out.notesAdded;
    notesUnchanged += out.notesUnchanged;
  }

  return {
    ok: failedCount === 0 && succeededCount > 0,
    fileCount: outcomes.length,
    succeededCount,
    failedCount,
    addedTexts,
    addedEntries,
    detailsFilled,
    unchangedEntries,
    conflictsFlagged,
    notesAdded,
    notesUnchanged,
    outcomes,
  };
}

function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error(`Failed to read ${file.name}`));
    reader.readAsText(file);
  });
}

export function ImportView({ onOpenText, onOpenConflicts }: ImportViewProps) {
  const { importAnnotatedText, importDictionaryBatch, importNotesBatch } = useApp();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<'text' | 'dict' | 'notes'>('text');
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [previewFileId, setPreviewFileId] = useState<string | null>(null);
  const [pastedRaw, setPastedRaw] = useState('');
  const [importing, setImporting] = useState(false);
  const [summary, setSummary] = useState<BatchSummary | null>(null);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) {
      return;
    }

    const incoming: SelectedFileItem[] = [];
    for (const file of Array.from(fileList)) {
      const content = await readFileAsText(file);
      incoming.push({
        id: `${file.name}:${file.size}:${file.lastModified}`,
        name: file.name,
        size: file.size,
        lastModified: file.lastModified,
        content,
      });
    }

    // Reset native input so selecting again appends rather than re-emitting stale state
    e.target.value = '';

    setSelectedFiles((prev) => {
      const existingIds = new Set(prev.map((item) => item.id));
      const uniqueNew = incoming.filter((item) => !existingIds.has(item.id));
      return [...prev, ...uniqueNew];
    });
  };

  const handleRemoveFile = (id: string) => {
    setSelectedFiles((prev) => prev.filter((item) => item.id !== id));
    setPreviewFileId((prev) => (prev === id ? null : prev));
  };

  const handleImportFiles = async () => {
    if (selectedFiles.length === 0) {
      return;
    }
    setImporting(true);
    setSummary(null);
    try {
      const outcomes: BatchFileOutcome[] = [];
      for (const file of selectedFiles) {
        if (mode === 'text') {
          const res = await importAnnotatedText(file.content, file.name);
          outcomes.push({
            sourceLabel: file.name,
            ok: res.ok,
            document: res.document,
            addedEntries: res.addedEntries,
            detailsFilled: res.detailsFilled,
            unchangedEntries: res.unchangedEntries,
            conflictsFlagged: res.conflictsFlagged,
            notesAdded: res.notesAdded,
            notesUnchanged: 0,
            issues: res.issues,
          });
        } else if (mode === 'dict') {
          const res = await importDictionaryBatch(file.content, file.name, 'auto');
          outcomes.push({
            sourceLabel: file.name,
            ok: res.ok,
            language: res.language,
            addedEntries: res.addedEntries,
            detailsFilled: res.detailsFilled,
            unchangedEntries: res.unchangedEntries,
            conflictsFlagged: res.conflictsFlagged,
            notesAdded: 0,
            notesUnchanged: 0,
            issues: res.issues,
          });
        } else {
          const res = await importNotesBatch(file.content, file.name, 'auto');
          outcomes.push({
            sourceLabel: file.name,
            ok: res.ok,
            addedEntries: 0,
            detailsFilled: 0,
            unchangedEntries: 0,
            conflictsFlagged: 0,
            notesAdded: res.notesAdded,
            notesUnchanged: res.notesUnchanged,
            issues: res.issues,
          });
        }
      }
      setSummary(summarizeOutcomes(outcomes));
    } finally {
      setImporting(false);
    }
  };

  const handleImportPasted = async () => {
    if (!pastedRaw.trim()) {
      return;
    }
    setImporting(true);
    setSummary(null);
    try {
      if (mode === 'text') {
        const res = await importAnnotatedText(pastedRaw, 'pasted.linguae.md');
        setSummary(
          summarizeOutcomes([
            {
              sourceLabel: 'pasted.linguae.md',
              ok: res.ok,
              document: res.document,
              addedEntries: res.addedEntries,
              detailsFilled: res.detailsFilled,
              unchangedEntries: res.unchangedEntries,
              conflictsFlagged: res.conflictsFlagged,
              notesAdded: res.notesAdded,
              notesUnchanged: 0,
              issues: res.issues,
            },
          ]),
        );
      } else if (mode === 'dict') {
        const res = await importDictionaryBatch(pastedRaw, 'pasted.linguae-dict.yaml', 'auto');
        setSummary(
          summarizeOutcomes([
            {
              sourceLabel: 'pasted.linguae-dict.yaml',
              ok: res.ok,
              language: res.language,
              addedEntries: res.addedEntries,
              detailsFilled: res.detailsFilled,
              unchangedEntries: res.unchangedEntries,
              conflictsFlagged: res.conflictsFlagged,
              notesAdded: 0,
              notesUnchanged: 0,
              issues: res.issues,
            },
          ]),
        );
      } else {
        const res = await importNotesBatch(pastedRaw, 'pasted.linguae-notes.yaml', 'auto');
        setSummary(
          summarizeOutcomes([
            {
              sourceLabel: 'pasted.linguae-notes.yaml',
              ok: res.ok,
              addedEntries: 0,
              detailsFilled: 0,
              unchangedEntries: 0,
              conflictsFlagged: 0,
              notesAdded: res.notesAdded,
              notesUnchanged: res.notesUnchanged,
              issues: res.issues,
            },
          ]),
        );
      }
    } finally {
      setImporting(false);
    }
  };

  const previewFile = previewFileId
    ? selectedFiles.find((item) => item.id === previewFileId) ?? null
    : null;

  return (
    <section className={styles.container}>
      <h1 className={styles.title}>Import</h1>
      <p className={styles.subtitle}>
        Import AI-authored annotated texts (<code>.linguae.md</code>, with{' '}
        <code>---notes---</code>), Personal Dictionary batches (<code>.linguae-dict.yaml</code> /{' '}
        <code>.json</code>), or Notes batches (<code>.linguae-notes.yaml</code> / <code>.json</code>
        ). Missing dictionary entries are added automatically; differing{' '}
        <strong>Explanation</strong> values never overwrite existing ones and appear as local-only
        conflicts.
      </p>

      <div className={styles.tabs}>
        <button
          type="button"
          className={`${styles.tabBtn} ${mode === 'text' ? styles.tabActive : ''}`}
          onClick={() => {
            setMode('text');
            setSummary(null);
          }}
        >
          Annotated Text (.linguae.md)
        </button>
        <button
          type="button"
          className={`${styles.tabBtn} ${mode === 'dict' ? styles.tabActive : ''}`}
          onClick={() => {
            setMode('dict');
            setSummary(null);
          }}
        >
          Personal Dictionary Batch (.yaml / .json)
        </button>
        <button
          type="button"
          className={`${styles.tabBtn} ${mode === 'notes' ? styles.tabActive : ''}`}
          onClick={() => {
            setMode('notes');
            setSummary(null);
          }}
        >
          Notes Batch (.yaml / .json)
        </button>
      </div>

      {/* Block 1: Choose Files + Selected File List + Single-File Contents Preview */}
      <div className={styles.card}>
        <span className={styles.label}>Choose Files</span>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".md,.yaml,.yml,.json,.txt"
          className={styles.hiddenInput}
          aria-label="Upload Files"
          onChange={(e) => void handleFilesSelected(e)}
        />

        <div className={styles.row}>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => fileInputRef.current?.click()}
          >
            Select Files
          </button>
        </div>

        {selectedFiles.length > 0 && (
          <div className={styles.fileList} role="list" aria-label="Selected Files">
            {selectedFiles.map((file) => {
              const isPreviewed = previewFile?.id === file.id;
              return (
                <div
                  key={file.id}
                  role="listitem"
                  className={`${styles.fileRow} ${isPreviewed ? styles.fileRowActive : ''}`}
                >
                  <button
                    type="button"
                    className={styles.fileSelectBtn}
                    aria-pressed={isPreviewed}
                    onClick={() =>
                      setPreviewFileId((prev) => (prev === file.id ? null : file.id))
                    }
                  >
                    <span className={styles.fileName}>{file.name}</span>
                  </button>
                  <button
                    type="button"
                    className={styles.removeFileBtn}
                    aria-label={`Remove ${file.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemoveFile(file.id);
                    }}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {previewFile && (
          <div className={styles.previewBlock} role="region" aria-label="Contents">
            <div className={styles.previewHeader}>
              <span className={styles.label} style={{ marginBottom: 0 }}>
                Contents
              </span>
              <span className={styles.previewMeta}>{previewFile.name}</span>
            </div>
            <pre className={styles.previewContent}>{previewFile.content}</pre>
          </div>
        )}

        <div className={styles.row} style={{ marginBottom: 0 }}>
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={importing || selectedFiles.length === 0}
            onClick={() => void handleImportFiles()}
          >
            {importing ? 'Importing…' : 'Import Files'}
          </button>
          <button
            type="button"
            className={styles.secondaryBtn}
            disabled={selectedFiles.length === 0}
            onClick={() => {
              setSelectedFiles([]);
              setPreviewFileId(null);
              setSummary(null);
            }}
          >
            Clear Files
          </button>
        </div>
      </div>

      {/* Block 2: Paste Contents */}
      <div className={styles.card}>
        <label className={styles.label} htmlFor="import-paste-raw">
          Paste Contents
        </label>
        <textarea
          id="import-paste-raw"
          className={styles.textarea}
          value={pastedRaw}
          onChange={(e) => setPastedRaw(e.target.value)}
          placeholder={
            mode === 'text'
              ? '---\ntitle: Example\nlanguage: de\n---\n\nEr {{ging|1}}[^n1].\n\n---annotations---\n1:\n  lemma: gehen\n  here: Simple past\n  explanation: to go\n\n---notes---\nn1:\n  header: Grammar Note\n  content: Verb stands second in main clauses.'
              : mode === 'dict'
                ? 'language: de\nentries:\n  - headword: gehen\n    explanation: to go; to walk'
                : 'notes:\n  - header: German V2 Word Order\n    content: In main clauses, the conjugated verb stands second.'
          }
        />

        <div className={styles.row} style={{ marginBottom: 0 }}>
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={importing || !pastedRaw.trim()}
            onClick={() => void handleImportPasted()}
          >
            {importing ? 'Importing…' : 'Import Pasted'}
          </button>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => {
              setPastedRaw('');
              setSummary(null);
            }}
          >
            Clear
          </button>
        </div>
      </div>

      {summary && (
        <div className={`${styles.summary} ${summary.ok ? styles.summaryOk : styles.summaryErr}`}>
          <strong>{summary.ok ? 'Import Completed' : 'Import Failed'}</strong>

          <ul className={styles.summaryList}>
            <li>
              Processed: {summary.succeededCount} succeeded, {summary.failedCount} failed (
              {summary.fileCount} total)
            </li>
            {mode !== 'notes' && (
              <>
                <li>New Personal Dictionary entries added: {summary.addedEntries}</li>
                <li>Existing entries with Details filled: {summary.detailsFilled}</li>
                <li>Unchanged existing entries: {summary.unchangedEntries}</li>
                <li>Local-only conflicts flagged: {summary.conflictsFlagged}</li>
              </>
            )}
            {(mode === 'notes' || summary.notesAdded > 0) && (
              <li>New Notes added: {summary.notesAdded}</li>
            )}
            {mode === 'notes' && <li>Unchanged existing Notes: {summary.notesUnchanged}</li>}
          </ul>

          {(summary.addedTexts.length > 0 || summary.conflictsFlagged > 0) && (
            <div className={styles.row} style={{ marginTop: '0.75rem', marginBottom: 0 }}>
              {summary.addedTexts.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  className={styles.primaryBtn}
                  onClick={() => onOpenText(doc.id)}
                >
                  {summary.addedTexts.length === 1 ? 'Open Text' : `Open: ${doc.title}`}
                </button>
              ))}
              {summary.conflictsFlagged > 0 && (
                <button type="button" className={styles.secondaryBtn} onClick={onOpenConflicts}>
                  Review Local Conflicts
                </button>
              )}
            </div>
          )}

          {summary.outcomes.some((o) => !o.ok || o.issues.length > 0) && (
            <div className={styles.fileResults}>
              {summary.outcomes
                .filter((o) => !o.ok || o.issues.length > 0)
                .map((out, idx) => (
                  <div key={`${out.sourceLabel}-${idx}`} className={styles.fileResultItem}>
                    <strong>{out.sourceLabel}</strong>: {out.ok ? 'Imported with warnings' : 'Failed'}
                    <div className={styles.issues}>
                      {out.issues.map((issue, iIdx) => (
                        <div
                          key={iIdx}
                          className={
                            issue.severity === 'error' ? styles.issueError : styles.issueWarning
                          }
                        >
                          [{issue.severity.toUpperCase()}] {issue.line ? `Line ${issue.line}: ` : ''}
                          {issue.message}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
