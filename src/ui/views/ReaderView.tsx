import { useCallback, useEffect, useMemo, useState } from 'react';
import { parseBodyMarkup, segmentPlainText, type TextDocument } from '../../core';
import {
  FloatingPopover,
  type PopoverAnchorRect,
  type PopoverTarget,
} from '../components/FloatingPopover';
import { NoteCitationPopover } from '../components/NoteCitationPopover';
import { useApp } from '../state/AppContext';
import { matchesShortcut, normalizeShortcutString } from '../utils/shortcut';
import styles from './ReaderView.module.css';

export interface ReaderViewProps {
  document: TextDocument;
  onBack: () => void;
  onEditText: () => void;
  onJumpToConflicts: () => void;
}

interface PendingPhraseSelection {
  surface: string;
  plainStart: number;
  plainEnd: number;
  anchor: PopoverAnchorRect;
}

interface NotePopoverTarget {
  citationId: string;
  anchor: PopoverAnchorRect;
}

export function ReaderView({
  document: doc,
  onBack,
  onEditText,
  onJumpToConflicts,
}: ReaderViewProps) {
  const { settings, notes, insertNoteCitation } = useApp();
  // Highlight toggle strictly OFF unless user enables it (DEC-009)
  const [showHighlights, setShowHighlights] = useState(settings.showHighlightsByDefault);
  const [popoverTarget, setPopoverTarget] = useState<PopoverTarget | null>(null);
  const [notePopoverTarget, setNotePopoverTarget] = useState<NotePopoverTarget | null>(null);
  const [noteInsertMode, setNoteInsertMode] = useState(false);
  const [phraseSelection, setPhraseSelection] = useState<PendingPhraseSelection | null>(null);

  useEffect(() => {
    if (!noteInsertMode) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNoteInsertMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [noteInsertMode]);

  const activeAnnotateShortcut = normalizeShortcutString(settings.annotatePhraseShortcut);

  useEffect(() => {
    if (!phraseSelection || popoverTarget || notePopoverTarget) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPhraseSelection(null);
        return;
      }
      if (matchesShortcut(e, activeAnnotateShortcut)) {
        e.preventDefault();
        setPopoverTarget({
          kind: 'unannotated',
          surface: phraseSelection.surface,
          plainStart: phraseSelection.plainStart,
          plainEnd: phraseSelection.plainEnd,
          anchor: phraseSelection.anchor,
        });
        setNotePopoverTarget(null);
        setPhraseSelection(null);
        window.getSelection()?.removeAllRanges();
      }
    };
    const onSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        setPhraseSelection(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('selectionchange', onSelectionChange);
    };
  }, [activeAnnotateShortcut, notePopoverTarget, phraseSelection, popoverTarget]);

  const parsed = useMemo(() => parseBodyMarkup(doc.bodyMarkup), [doc.bodyMarkup]);

  const tokenOffsets = useMemo(() => {
    const offsets: number[] = [];
    let cursor = 0;
    for (const token of parsed.tokens) {
      offsets.push(cursor);
      if (token.type === 'text') {
        cursor += token.value.length;
      } else if (token.type === 'span') {
        cursor += token.surface.length;
      }
      // noteCitation contributes 0 plain-text chars
    }
    return offsets;
  }, [parsed.tokens]);

  const placeNoteAfter = useCallback(
    async (plainEnd: number, el: HTMLElement) => {
      const rect = el.getBoundingClientRect();
      const anchor: PopoverAnchorRect = {
        top: rect.top,
        left: rect.right,
        bottom: rect.bottom,
        right: rect.right,
      };
      const res = await insertNoteCitation(doc.id, plainEnd);
      setNoteInsertMode(false);
      setPopoverTarget(null);
      setPhraseSelection(null);
      if (res.ok && res.citationId) {
        setNotePopoverTarget({ citationId: res.citationId, anchor });
      }
    },
    [doc.id, insertNoteCitation],
  );

  const openAnnotated = useCallback(
    (annotationId: string, surface: string, plainEnd: number, el: HTMLElement) => {
      if (noteInsertMode) {
        void placeNoteAfter(plainEnd, el);
        return;
      }
      setPhraseSelection(null);
      setNotePopoverTarget(null);
      const rect = el.getBoundingClientRect();
      setPopoverTarget({
        kind: 'annotated',
        annotationId,
        surface,
        anchor: { top: rect.top, left: rect.left, bottom: rect.bottom, right: rect.right },
      });
    },
    [noteInsertMode, placeNoteAfter],
  );

  const openUnannotated = useCallback(
    (surface: string, plainStart: number, plainEnd: number, el: HTMLElement) => {
      if (noteInsertMode) {
        void placeNoteAfter(plainEnd, el);
        return;
      }
      const sel = window.getSelection();
      if (sel && sel.toString().trim().length > surface.trim().length) {
        return; // Let phrase selection handler offer multi-word annotation
      }
      setPhraseSelection(null);
      setNotePopoverTarget(null);
      const rect = el.getBoundingClientRect();
      setPopoverTarget({
        kind: 'unannotated',
        surface,
        plainStart,
        plainEnd,
        anchor: { top: rect.top, left: rect.left, bottom: rect.bottom, right: rect.right },
      });
    },
    [noteInsertMode, placeNoteAfter],
  );

  const handleMouseUpInText = useCallback(
    (tokenBaseOffset: number, rawTokenText: string, containerEl: HTMLElement) => {
      if (noteInsertMode) {
        return;
      }
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        return;
      }
      const selectedStr = sel.toString();
      const trimmed = selectedStr.trim();
      if (!trimmed || trimmed.length < 2) {
        return;
      }
      const range = sel.getRangeAt(0);
      if (!containerEl.contains(range.startContainer) || !containerEl.contains(range.endContainer)) {
        return;
      }

      // Compute plain offset within this plain text segment via DOM range clone
      const preRange = document.createRange();
      preRange.selectNodeContents(containerEl);
      preRange.setEnd(range.startContainer, range.startOffset);
      const localStart = preRange.toString().length;
      const localEnd = localStart + selectedStr.length;

      // Trim leading/trailing whitespace from selection range
      const leadTrim = selectedStr.length - selectedStr.trimStart().length;
      const trailTrim = selectedStr.length - selectedStr.trimEnd().length;
      const adjStart = localStart + leadTrim;
      const adjEnd = localEnd - trailTrim;

      if (adjStart >= 0 && adjEnd <= rawTokenText.length && adjEnd > adjStart) {
        const rect = range.getBoundingClientRect();
        setPhraseSelection({
          surface: rawTokenText.slice(adjStart, adjEnd),
          plainStart: tokenBaseOffset + adjStart,
          plainEnd: tokenBaseOffset + adjEnd,
          anchor: { top: rect.top, left: rect.left, bottom: rect.bottom, right: rect.right },
        });
      }
    },
    [noteInsertMode],
  );

  const activeAnnotationId =
    popoverTarget?.kind === 'annotated' ? popoverTarget.annotationId : null;

  return (
    <article className={styles.container}>
      <div className={styles.toolbar}>
        <div className={styles.toolbarLeft}>
          <button type="button" className={styles.btn} onClick={onBack}>
            ← Texts
          </button>
          <span className={styles.langBadge}>{doc.language}</span>
        </div>

        <div className={styles.toolbarRight}>
          <label className={styles.toggleLabel}>
            <input
              type="checkbox"
              checked={showHighlights}
              onChange={(e) => setShowHighlights(e.target.checked)}
            />
            Highlight Annotated Spans
          </label>
          <button type="button" className={styles.btn} onClick={onEditText}>
            Edit Text
          </button>
        </div>
      </div>

      <header className={styles.docHeader}>
        <h1 className={styles.title}>{doc.title}</h1>
        {doc.source && <div className={styles.meta}>{doc.source}</div>}
      </header>

      {parsed.errors.length > 0 && (
        <div className={styles.errorBox}>
          Markup warning: {parsed.errors[0]?.message} Use <strong>Edit Text</strong> to fix.
        </div>
      )}

      <div
        className={`${styles.readingBody} ${noteInsertMode ? styles.noteInsertCursor : ''}`}
        style={{ fontSize: `${settings.fontSizePx}px` }}
        data-highlights={showHighlights ? 'on' : 'off'}
      >
        {parsed.tokens.map((token, idx) => {
          const baseOffset = tokenOffsets[idx] ?? 0;

          if (token.type === 'noteCitation') {
            const cit = doc.noteCitations?.[token.citationId];
            const linked = cit?.noteId
              ? notes.find((n) => n.id === cit.noteId && !n.deletedAt)
              : undefined;
            return (
              <button
                key={`n-${token.citationId}-${idx}`}
                type="button"
                className={`${styles.noteMarker} ${linked ? '' : styles.noteMarkerUnlinked}`}
                data-note-citation-id={token.citationId}
                aria-label={linked ? `Note: ${linked.header}` : 'Unlinked Note Citation'}
                title={linked ? linked.header : 'Note Citation'}
                onClick={(e) => {
                  e.stopPropagation();
                  setNoteInsertMode(false);
                  setPopoverTarget(null);
                  setPhraseSelection(null);
                  const rect = e.currentTarget.getBoundingClientRect();
                  setNotePopoverTarget({
                    citationId: token.citationId,
                    anchor: {
                      top: rect.top,
                      left: rect.left,
                      bottom: rect.bottom,
                      right: rect.right,
                    },
                  });
                }}
              >
                *
              </button>
            );
          }

          if (token.type === 'span') {
            const isActive = activeAnnotationId === token.annotationId;
            const spanClass = isActive
              ? styles.annotatedActive
              : showHighlights
                ? styles.annotatedHighlighted
                : styles.annotatedClean;

            return (
              <span
                key={`s-${idx}`}
                className={spanClass}
                data-annotated="true"
                data-annotation-id={token.annotationId}
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  openAnnotated(
                    token.annotationId,
                    token.surface,
                    baseOffset + token.surface.length,
                    e.currentTarget,
                  );
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openAnnotated(
                      token.annotationId,
                      token.surface,
                      baseOffset + token.surface.length,
                      e.currentTarget,
                    );
                  }
                }}
              >
                {token.surface}
              </span>
            );
          }

          const segments = segmentPlainText(token.value, doc.language);
          return (
            <span
              key={`t-${idx}`}
              onMouseUp={(e) => handleMouseUpInText(baseOffset, token.value, e.currentTarget)}
            >
              {segments.map((seg, sIdx) => {
                if (!seg.isWordLike) {
                  return <span key={sIdx}>{seg.text}</span>;
                }
                const plainStart = baseOffset + seg.start;
                const plainEnd = baseOffset + seg.end;
                return (
                  <span
                    key={sIdx}
                    className={styles.word}
                    onClick={(e) => {
                      e.stopPropagation();
                      openUnannotated(seg.text, plainStart, plainEnd, e.currentTarget);
                    }}
                  >
                    {seg.text}
                  </span>
                );
              })}
            </span>
          );
        })}
      </div>

      {phraseSelection && !popoverTarget && !notePopoverTarget && (
        <div className={styles.phraseHintLayer} role="status" aria-live="polite">
          Press <kbd className={styles.phraseHintKey}>{activeAnnotateShortcut}</kbd> to annotate
        </div>
      )}

      <div className={styles.floatingNoteControl}>
        {noteInsertMode && (
          <span className={styles.noteInsertHint}>Click a word to place *</span>
        )}
        <button
          type="button"
          className={`${styles.floatingNoteBtn} ${noteInsertMode ? styles.floatingNoteBtnActive : ''}`}
          aria-pressed={noteInsertMode}
          onClick={() => {
            setNoteInsertMode((prev) => !prev);
            setPopoverTarget(null);
            setNotePopoverTarget(null);
            setPhraseSelection(null);
          }}
        >
          {noteInsertMode ? 'Cancel Note' : '* Note'}
        </button>
      </div>

      {popoverTarget && (
        <FloatingPopover
          document={doc}
          target={popoverTarget}
          onClose={() => setPopoverTarget(null)}
          onJumpToConflicts={onJumpToConflicts}
        />
      )}

      {notePopoverTarget && (
        <NoteCitationPopover
          document={doc}
          citationId={notePopoverTarget.citationId}
          anchor={notePopoverTarget.anchor}
          onClose={() => setNotePopoverTarget(null)}
        />
      )}
    </article>
  );
}
