import { useMemo, useState } from 'react';
import { validateMarkupAgainstAnnotations, type TextDocument } from '../../core';
import { useApp } from '../state/AppContext';
import styles from './TextEditorView.module.css';

export interface TextEditorViewProps {
  document: TextDocument;
  onCancel: () => void;
  onSaved: () => void;
}

export function TextEditorView({ document: doc, onCancel, onSaved }: TextEditorViewProps) {
  const { saveText } = useApp();
  const [title, setTitle] = useState(doc.title);
  const [language, setLanguage] = useState(doc.language);
  const [tagsText, setTagsText] = useState((doc.tags ?? []).join(', '));
  const [source, setSource] = useState(doc.source ?? '');
  const [bodyMarkup, setBodyMarkup] = useState(doc.bodyMarkup);
  const [pruneOrphans, setPruneOrphans] = useState(false);
  const [saving, setSaving] = useState(false);

  const issues = useMemo(
    () =>
      validateMarkupAgainstAnnotations(
        bodyMarkup,
        Object.keys(doc.annotations),
        Object.keys(doc.noteCitations ?? {}),
      ),
    [bodyMarkup, doc.annotations, doc.noteCitations],
  );
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  const unusedIds = warnings
    .filter((w) => w.code === 'UNUSED_ANNOTATION_DEFINITION' && w.annotationId)
    .map((w) => w.annotationId!);

  const handleSave = async () => {
    if (errors.length > 0 || !title.trim() || !language.trim()) {
      return;
    }
    setSaving(true);
    try {
      const nextAnnotations = { ...doc.annotations };
      if (pruneOrphans) {
        for (const id of unusedIds) {
          delete nextAnnotations[id];
        }
      }
      const tags = tagsText
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      const updated: TextDocument = {
        ...doc,
        title: title.trim(),
        language: language.trim().toLowerCase(),
        bodyMarkup,
        annotations: nextAnnotations,
      };
      if (tags.length > 0) {
        updated.tags = tags;
      } else {
        delete updated.tags;
      }
      if (source.trim()) {
        updated.source = source.trim();
      } else {
        delete updated.source;
      }
      await saveText(updated);
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={styles.container}>
      <div className={styles.header}>
        <h1 className={styles.title}>Edit Text</h1>
        <div className={styles.actions}>
          <button type="button" className={styles.secondaryBtn} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={saving || errors.length > 0 || !title.trim() || !language.trim()}
            onClick={() => void handleSave()}
          >
            Save Changes
          </button>
        </div>
      </div>

      <div className={styles.metaGrid}>
        <div>
          <label className={styles.label} htmlFor="edit-title">
            Title
          </label>
          <input
            id="edit-title"
            type="text"
            className={styles.input}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div>
          <label className={styles.label} htmlFor="edit-lang">
            Language
          </label>
          <input
            id="edit-lang"
            type="text"
            className={styles.input}
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
          />
        </div>
      </div>

      <div className={styles.metaGrid}>
        <div>
          <label className={styles.label} htmlFor="edit-tags">
            Tags (Comma-Separated)
          </label>
          <input
            id="edit-tags"
            type="text"
            className={styles.input}
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
          />
        </div>
        <div>
          <label className={styles.label} htmlFor="edit-source">
            Source (Optional)
          </label>
          <input
            id="edit-source"
            type="text"
            className={styles.input}
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
        </div>
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="edit-markup">
          Body Markup (&#123;&#123;word|id&#125;&#125;)
        </label>
        <textarea
          id="edit-markup"
          className={styles.textarea}
          value={bodyMarkup}
          onChange={(e) => setBodyMarkup(e.target.value)}
        />
        <p className={styles.hint}>
          Keep <code>&#123;&#123;word|id&#125;&#125;</code> and <code>[^id]</code> markers intact
          to preserve linked explanations and note citations while fixing typos or adding paragraphs.
        </p>
      </div>

      {issues.length > 0 && (
        <div className={styles.issueList}>
          {errors.map((err, i) => (
            <div key={`e-${i}`} className={styles.errorItem}>
              {err.line ? `Line ${err.line}: ` : ''}
              {err.message}
            </div>
          ))}
          {unusedIds.length > 0 && (
            <div className={styles.warningItem}>
              <span>
                Unused annotation IDs: {unusedIds.join(', ')}
              </span>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <input
                  type="checkbox"
                  checked={pruneOrphans}
                  onChange={(e) => setPruneOrphans(e.target.checked)}
                />
                Clean Up on Save
              </label>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
