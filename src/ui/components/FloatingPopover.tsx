import { useEffect, useMemo, useRef, useState } from 'react';
import {
  normalizeHeadwordKey,
  type DictionaryLookupResult,
  type TextDocument,
} from '../../core';
import { useApp } from '../state/AppContext';
import { DictionaryLookupDrawer } from './DictionaryLookupDrawer';
import styles from './FloatingPopover.module.css';

export interface PopoverAnchorRect {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

export type PopoverTarget =
  | {
      kind: 'annotated';
      annotationId: string;
      surface: string;
      anchor: PopoverAnchorRect;
    }
  | {
      kind: 'unannotated';
      surface: string;
      plainStart: number;
      plainEnd: number;
      anchor: PopoverAnchorRect;
    };

export interface FloatingPopoverProps {
  document: TextDocument;
  target: PopoverTarget;
  onClose: () => void;
  onJumpToConflicts?: () => void;
}

export function FloatingPopover({
  document: doc,
  target,
  onClose,
  onJumpToConflicts,
}: FloatingPopoverProps) {
  const { dictionaries, conflicts, upsertAnnotation, removeAnnotation } = useApp();
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const dict = dictionaries[doc.language];
  const annotation =
    target.kind === 'annotated' ? doc.annotations[target.annotationId] : undefined;
  const linkedEntry = annotation?.lemma ? dict?.entries[annotation.lemma] : undefined;
  const activeLinkedEntry = linkedEntry && !linkedEntry.deletedAt ? linkedEntry : undefined;

  // Read-only by default for annotated words (DEC-010); unannotated opens straight into Add Note (DEC-027)
  const [editing, setEditing] = useState(target.kind === 'unannotated');
  const [showDetails, setShowDetails] = useState(false);
  const [showLookup, setShowLookup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dragPos, setDragPos] = useState<{ left: number; top: number } | null>(null);
  const dragStateRef = useRef<{
    startX: number;
    startY: number;
    origLeft: number;
    origTop: number;
    width: number;
  } | null>(null);

  // Explicit triangle-button dropdown toggles (never auto-open on textbox focus)
  const [lemmaListOpen, setLemmaListOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerListOpen, setPickerListOpen] = useState(false);

  // Edit form fields
  const [editLemma, setEditLemma] = useState('');
  const [editExplanation, setEditExplanation] = useState('');
  const [editHere, setEditHere] = useState('');
  const [editDetails, setEditDetails] = useState('');
  const [showEditDetails, setShowEditDetails] = useState(false);

  // Reset local state when switching target
  useEffect(() => {
    setEditing(target.kind === 'unannotated');
    setShowDetails(false);
    setShowLookup(false);
    setError(null);
    setLemmaListOpen(false);
    setPickerQuery('');
    setPickerListOpen(false);
    setEditLemma('');
    setEditExplanation('');
    setEditHere('');
    setEditDetails('');
    setShowEditDetails(false);
    setDragPos(null);
    dragStateRef.current = null;
  }, [target]);

  // Close on Escape or outside click
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      const node = popoverRef.current;
      if (node && !node.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [onClose]);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') {
      return;
    }
    const targetEl = e.target as HTMLElement;
    if (targetEl.closest('button')) {
      return;
    }
    const node = popoverRef.current;
    if (!node) {
      return;
    }
    const rect = node.getBoundingClientRect();
    dragStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origLeft: rect.left,
      origTop: rect.top,
      width: rect.width,
    };
    e.preventDefault();

    const onMove = (moveEvent: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds) {
        return;
      }
      const nextLeft = ds.origLeft + (moveEvent.clientX - ds.startX);
      const nextTop = ds.origTop + (moveEvent.clientY - ds.startY);
      const maxLeft = Math.max(8, window.innerWidth - ds.width - 8);
      const maxTop = Math.max(8, window.innerHeight - 60);
      setDragPos({
        left: Math.round(Math.min(maxLeft, Math.max(8, nextLeft))),
        top: Math.round(Math.min(maxTop, Math.max(8, nextTop))),
      });
    };

    const onUp = () => {
      dragStateRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const positionStyle = useMemo(() => {
    if (dragPos) {
      return {
        left: `${dragPos.left}px`,
        top: `${dragPos.top}px`,
      };
    }

    const width = Math.min(360, window.innerWidth - 24);
    let left = target.anchor.left;
    if (left + width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - width - 12);
    }
    if (left < 12) {
      left = 12;
    }

    const preferBelow = target.anchor.bottom + 8;
    const spaceBelow = window.innerHeight - target.anchor.bottom - 16;
    if (spaceBelow >= 220 || target.anchor.top < 240) {
      return {
        left: `${Math.round(left)}px`,
        top: `${Math.round(Math.min(preferBelow, Math.max(12, window.innerHeight - 160)))}px`,
      };
    }

    return {
      left: `${Math.round(left)}px`,
      bottom: `${Math.round(Math.max(12, window.innerHeight - target.anchor.top + 8))}px`,
    };
  }, [dragPos, target.anchor]);

  const exactCandidateKey = normalizeHeadwordKey(target.surface, doc.language);
  const exactCandidateRaw = dict?.entries[exactCandidateKey];
  const exactCandidate =
    target.kind === 'unannotated' && exactCandidateRaw && !exactCandidateRaw.deletedAt
      ? { key: exactCandidateKey, entry: exactCandidateRaw }
      : undefined;

  const allDictEntries = useMemo(() => {
    if (!dict) {
      return [];
    }
    return Object.entries(dict.entries)
      .filter(([, entry]) => !entry.deletedAt)
      .sort(([, a], [, b]) => a.headword.localeCompare(b.headword, doc.language));
  }, [dict, doc.language]);

  const lemmaMatches = useMemo(() => {
    if (!lemmaListOpen) {
      return [];
    }
    const q = editLemma.trim().toLowerCase();
    if (!q) {
      return allDictEntries;
    }
    return allDictEntries.filter(
      ([key, entry]) =>
        key.includes(q) || entry.headword.toLowerCase().includes(q),
    );
  }, [allDictEntries, editLemma, lemmaListOpen]);

  const pickerMatches = useMemo(() => {
    if (target.kind !== 'unannotated') {
      return [];
    }
    const q = pickerQuery.trim().toLowerCase();
    if (!q && !pickerListOpen) {
      return [];
    }
    if (!q) {
      return allDictEntries;
    }
    return allDictEntries.filter(
      ([key, entry]) =>
        key.includes(q) ||
        entry.headword.toLowerCase().includes(q) ||
        entry.explanation.toLowerCase().includes(q),
    );
  }, [allDictEntries, pickerListOpen, pickerQuery, target.kind]);

  const localConflictForLemma = useMemo(() => {
    const key = annotation?.lemma ?? exactCandidate?.key;
    if (!key) {
      return undefined;
    }
    return conflicts.find(
      (c) => c.language === doc.language && c.normalizedHeadword === key,
    );
  }, [annotation?.lemma, conflicts, doc.language, exactCandidate?.key]);

  const beginEdit = (seed?: { lemma?: string; explanation?: string; details?: string; here?: string }) => {
    setEditLemma(seed?.lemma ?? activeLinkedEntry?.headword ?? annotation?.lemma ?? '');
    setEditExplanation(seed?.explanation ?? activeLinkedEntry?.explanation ?? '');
    setEditHere(seed?.here ?? annotation?.here ?? '');
    const initialDetails = seed?.details ?? activeLinkedEntry?.details ?? '';
    setEditDetails(initialDetails);
    setShowEditDetails(initialDetails.length > 0);
    setShowLookup(false);
    setError(null);
    setEditing(true);
  };

  const handleAttachExisting = async (headword: string) => {
    if (target.kind !== 'unannotated') {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await upsertAnnotation({
        textId: doc.id,
        wrapRange: { start: target.plainStart, end: target.plainEnd },
        lemma: headword,
      });
      if (!res.ok) {
        setError(res.error ?? 'Could not attach word.');
        return;
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const effectiveLemma = editLemma.trim() || target.surface.trim();
      const res = await upsertAnnotation({
        textId: doc.id,
        annotationId: target.kind === 'annotated' ? target.annotationId : undefined,
        wrapRange:
          target.kind === 'unannotated'
            ? { start: target.plainStart, end: target.plainEnd }
            : undefined,
        lemma: effectiveLemma,
        fallbackHeadword: target.surface.trim(),
        explanation: editExplanation,
        here: editHere,
        details: editDetails,
      });
      if (!res.ok) {
        setError(res.error ?? 'Could not save annotation.');
        return;
      }
      setEditing(false);
      if (target.kind === 'unannotated') {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    if (target.kind !== 'annotated') {
      return;
    }
    setSaving(true);
    try {
      await removeAnnotation(doc.id, target.annotationId);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleLookupInsert = (result: DictionaryLookupResult) => {
    if (editing) {
      setEditExplanation(result.definition);
      if (!editLemma.trim()) {
        setEditLemma(result.headword);
      }
      setShowLookup(false);
    } else {
      beginEdit({
        lemma: activeLinkedEntry?.headword ?? annotation?.lemma ?? result.headword,
        explanation: result.definition,
        details: activeLinkedEntry?.details ?? result.extra,
        here: annotation?.here,
      });
    }
  };

  const handleLookupAppendDetails = (result: DictionaryLookupResult) => {
    const snippet = [result.providerName, result.partOfSpeech, result.extra ?? result.definition]
      .filter(Boolean)
      .join(' — ');
    if (editing) {
      setEditDetails((prev) => (prev.trim() ? `${prev.trim()}\n\n${snippet}` : snippet));
      setShowEditDetails(true);
      setShowLookup(false);
    } else {
      const merged = activeLinkedEntry?.details
        ? `${activeLinkedEntry.details}\n\n${snippet}`
        : snippet;
      beginEdit({
        lemma: activeLinkedEntry?.headword ?? annotation?.lemma ?? result.headword,
        explanation: activeLinkedEntry?.explanation ?? '',
        details: merged,
        here: annotation?.here,
      });
    }
  };

  const displayHeadword = activeLinkedEntry?.headword ?? annotation?.lemma;
  const lookupInitialTerm =
    editing && editLemma.trim()
      ? editLemma.trim()
      : displayHeadword || target.surface;

  return (
    <div
      ref={popoverRef}
      className={styles.popover}
      style={positionStyle}
      role="dialog"
      aria-label={`Note for ${target.surface}`}
    >
      <div
        className={styles.header}
        data-testid="popover-drag-handle"
        onPointerDown={handleHeaderPointerDown}
      >
        <div className={styles.wordGroup}>
          <span className={styles.dragGrip} aria-hidden="true">
            ⋮⋮
          </span>
          <span className={styles.surface}>{target.surface}</span>
          {displayHeadword &&
            normalizeHeadwordKey(displayHeadword, doc.language) !==
              normalizeHeadwordKey(target.surface, doc.language) && (
              <>
                <span className={styles.lemmaArrow}>→</span>
                <span className={styles.lemma}>{displayHeadword}</span>
              </>
            )}
        </div>
        <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>

      {error && <div className={styles.errorMsg}>{error}</div>}

      {/* STATE C: Edit / Add Note mode (default for unannotated words — DEC-027) */}
      {editing && (
        <div>
          {target.kind === 'unannotated' && exactCandidate && (
            <div className={styles.candidateCard}>
              <div className={styles.candidateHeader}>
                <span className={styles.label}>Explanation ({exactCandidate.entry.headword})</span>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={saving}
                  onClick={() => void handleAttachExisting(exactCandidate.entry.headword)}
                >
                  Attach
                </button>
              </div>
              <p className={styles.value}>{exactCandidate.entry.explanation}</p>
            </div>
          )}

          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor="pop-lemma">
              Headword
            </label>
            <div className={styles.comboRow}>
              <input
                id="pop-lemma"
                type="text"
                className={styles.input}
                autoComplete="off"
                value={editLemma}
                onChange={(e) => setEditLemma(e.target.value)}
              />
              <button
                type="button"
                className={styles.comboToggleBtn}
                aria-label="Toggle Headword List"
                aria-expanded={lemmaListOpen}
                onClick={() => setLemmaListOpen((prev) => !prev)}
              >
                {lemmaListOpen ? '▴' : '▾'}
              </button>
            </div>
            {lemmaListOpen && (
              <div className={styles.pickerResults}>
                {lemmaMatches.length === 0 ? (
                  <div className={styles.emptyNote}>No matching entries.</div>
                ) : (
                  lemmaMatches.map(([key, entry]) => (
                    <div key={key} className={styles.pickerRow}>
                      <span className={styles.pickerInfo}>
                        <strong>{entry.headword}</strong> — {entry.explanation}
                      </span>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={() => {
                          setEditLemma(entry.headword);
                          if (!editExplanation.trim()) {
                            setEditExplanation(entry.explanation);
                          }
                          if (!editDetails.trim() && entry.details) {
                            setEditDetails(entry.details);
                            setShowEditDetails(true);
                          }
                          setLemmaListOpen(false);
                        }}
                      >
                        Select
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor="pop-explanation">
              Explanation
            </label>
            <textarea
              id="pop-explanation"
              className={styles.textarea}
              value={editExplanation}
              onChange={(e) => setEditExplanation(e.target.value)}
            />
            {(editLemma.trim() || target.surface.trim()) && (
              <p className={styles.hint}>
                Stored under Personal Dictionary ({doc.language}).
              </p>
            )}
          </div>

          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor="pop-here">
              Here:
            </label>
            <textarea
              id="pop-here"
              className={styles.textarea}
              value={editHere}
              onChange={(e) => setEditHere(e.target.value)}
            />
          </div>

          <div className={styles.section}>
            <button
              type="button"
              className={styles.detailsToggle}
              onClick={() => setShowEditDetails((prev) => !prev)}
            >
              {showEditDetails ? '▾' : '▸'} Details
            </button>
            {showEditDetails && (
              <textarea
                aria-label="Details"
                className={styles.textarea}
                value={editDetails}
                onChange={(e) => setEditDetails(e.target.value)}
                placeholder="IPA, part of speech, principal parts, examples, notes…"
              />
            )}
          </div>

          {showLookup && (
            <DictionaryLookupDrawer
              initialTerm={lookupInitialTerm}
              language={doc.language}
              onInsertExplanation={handleLookupInsert}
              onAppendDetails={handleLookupAppendDetails}
              onClose={() => setShowLookup(false)}
            />
          )}

          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={saving}
              onClick={() => void handleSave()}
            >
              Save
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => {
                if (target.kind === 'unannotated') {
                  onClose();
                } else {
                  setEditing(false);
                  setShowLookup(false);
                  setLemmaListOpen(false);
                }
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => setShowLookup((prev) => !prev)}
            >
              Import Explanation From…
            </button>
            {target.kind === 'annotated' && (
              <button
                type="button"
                className={styles.dangerBtn}
                disabled={saving}
                onClick={() => void handleRemove()}
              >
                Remove
              </button>
            )}
          </div>

          {target.kind === 'unannotated' && (
            <div className={styles.picker}>
              <label className={styles.fieldLabel} htmlFor="pop-picker">
                Link Existing Headword
              </label>
              <div className={styles.comboRow}>
                <input
                  id="pop-picker"
                  type="text"
                  className={styles.input}
                  autoComplete="off"
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Search Personal Dictionary…"
                />
                <button
                  type="button"
                  className={styles.comboToggleBtn}
                  aria-label="Toggle Personal Dictionary List"
                  aria-expanded={pickerListOpen}
                  onClick={() => setPickerListOpen((prev) => !prev)}
                >
                  {pickerListOpen ? '▴' : '▾'}
                </button>
              </div>
              {(pickerListOpen || pickerQuery.trim().length > 0) && (
                <div className={styles.pickerResults}>
                  {pickerMatches.length === 0 ? (
                    <div className={styles.emptyNote}>No matching entries.</div>
                  ) : (
                    pickerMatches.map(([key, entry]) => (
                      <div key={key} className={styles.pickerRow}>
                        <span className={styles.pickerInfo}>
                          <strong>{entry.headword}</strong> — {entry.explanation}
                        </span>
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          disabled={saving}
                          onClick={() => void handleAttachExisting(entry.headword)}
                        >
                          Attach
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* STATE A: Annotated (read-only) */}
      {!editing && target.kind === 'annotated' && (
        <div>
          {(activeLinkedEntry?.explanation || !annotation?.here) && (
            <div className={styles.section}>
              <div className={styles.label}>Explanation</div>
              {activeLinkedEntry?.explanation ? (
                <p className={styles.value}>{activeLinkedEntry.explanation}</p>
              ) : (
                <p className={styles.emptyNote}>No entry linked in Personal Dictionary yet.</p>
              )}
            </div>
          )}

          {annotation?.here && (
            <div className={styles.section}>
              <div className={styles.label}>Here:</div>
              <p className={styles.value}>{annotation.here}</p>
            </div>
          )}

          {localConflictForLemma && (
            <div className={styles.conflictNotice}>
              Local import conflict exists for “{localConflictForLemma.displayHeadword}”.{' '}
              {onJumpToConflicts && (
                <button
                  type="button"
                  className={styles.detailsToggle}
                  onClick={onJumpToConflicts}
                >
                  Review
                </button>
              )}
            </div>
          )}

          <div className={styles.section}>
            <button
              type="button"
              className={styles.detailsToggle}
              aria-expanded={showDetails}
              onClick={() => setShowDetails((prev) => !prev)}
            >
              {showDetails ? '▾' : '▸'} Details
            </button>
            {showDetails && (
              <div className={styles.detailsBody}>
                {activeLinkedEntry?.details ? (
                  activeLinkedEntry.details
                ) : (
                  <em>No extra details recorded.</em>
                )}
              </div>
            )}
          </div>

          {showLookup && (
            <DictionaryLookupDrawer
              initialTerm={lookupInitialTerm}
              language={doc.language}
              onInsertExplanation={handleLookupInsert}
              onAppendDetails={handleLookupAppendDetails}
              onClose={() => setShowLookup(false)}
            />
          )}

          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => beginEdit()}
            >
              Edit
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => setShowLookup((prev) => !prev)}
            >
              Import Explanation From…
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
