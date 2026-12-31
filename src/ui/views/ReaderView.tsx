import { useCallback, useMemo, useState } from 'react';
import { parseBodyMarkup, segmentPlainText, type TextDocument } from '../../core';
import { FloatingPopover, type PopoverTarget } from '../components/FloatingPopover';
import { useApp } from '../state/AppContext';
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
  anchor: { top: number; left: number; bottom: number; right: number };
}

export function ReaderView({
  document: doc,
  onBack,
  onEditText,
  onJumpToConflicts,
}: ReaderViewProps) {
  const { settings } = useApp();
  // Highlight toggle strictly OFF unless user enables it (DEC-009)
  const [showHighlights, setShowHighlights] = useState(settings.showHighlightsByDefault);
  const [popoverTarget, setPopoverTarget] = useState<PopoverTarget | null>(null);
  const [phraseSelection, setPhraseSelection] = useState<PendingPhraseSelection | null>(null);

  const parsed = useMemo(() => parseBodyMarkup(doc.bodyMarkup), [doc.bodyMarkup]);

  const tokenOffsets = useMemo(() => {
    const offsets: number[] = [];
    let cursor = 0;
    for (const token of parsed.tokens) {
      offsets.push(cursor);
      cursor += token.type === 'text' ? token.value.length : token.surface.length;
    }
    return offsets;
  }, [parsed.tokens]);

  const openAnnotated = useCallback(
    (annotationId: string, surface: string, el: HTMLElement) => {
      setPhraseSelection(null);
      const rect = el.getBoundingClientRect();
      setPopoverTarget({
        kind: 'annotated',
        annotationId,
        surface,
        anchor: { top: rect.top, left: rect.left, bottom: rect.bottom, right: rect.right },
      });
    },
    [],
  );

  const openUnannotated = useCallback(
    (surface: string, plainStart: number, plainEnd: number, el: HTMLElement) => {
      const sel = window.getSelection();
      if (sel && sel.toString().trim().length > surface.trim().length) {
        return; // Let phrase selection handler offer multi-word annotation
      }
      setPhraseSelection(null);
      const rect = el.getBoundingClientRect();
      setPopoverTarget({
        kind: 'unannotated',
        surface,
        plainStart,
        plainEnd,
        anchor: { top: rect.top, left: rect.left, bottom: rect.bottom, right: rect.right },
      });
    },
    [],
  );

  const handleMouseUpInText = useCallback(
    (tokenBaseOffset: number, rawTokenText: string, containerEl: HTMLElement) => {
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
    [],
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

      {phraseSelection && (
        <div className={styles.selectionBar}>
          <span>Selected “{phraseSelection.surface}”</span>
          <button
            type="button"
            className={styles.selectionBtn}
            onClick={() => {
              setPopoverTarget({
                kind: 'unannotated',
                surface: phraseSelection.surface,
                plainStart: phraseSelection.plainStart,
                plainEnd: phraseSelection.plainEnd,
                anchor: phraseSelection.anchor,
              });
              setPhraseSelection(null);
            }}
          >
            Annotate Phrase
          </button>
          <button type="button" className={styles.btn} onClick={() => setPhraseSelection(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div
        className={styles.readingBody}
        style={{ fontSize: `${settings.fontSizePx}px` }}
        data-highlights={showHighlights ? 'on' : 'off'}
      >
        {parsed.tokens.map((token, idx) => {
          const baseOffset = tokenOffsets[idx] ?? 0;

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
                  openAnnotated(token.annotationId, token.surface, e.currentTarget);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openAnnotated(token.annotationId, token.surface, e.currentTarget);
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

      {popoverTarget && (
        <FloatingPopover
          document={doc}
          target={popoverTarget}
          onClose={() => setPopoverTarget(null)}
          onJumpToConflicts={onJumpToConflicts}
        />
      )}
    </article>
  );
}
