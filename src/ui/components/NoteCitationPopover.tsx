import { useEffect, useMemo, useRef, useState } from 'react';
import type { TextDocument } from '../../core';
import { useApp } from '../state/AppContext';
import type { PopoverAnchorRect } from './FloatingPopover';
import styles from './FloatingPopover.module.css';

export interface NoteCitationPopoverProps {
  document: TextDocument;
  citationId: string;
  anchor: PopoverAnchorRect;
  onClose: () => void;
}

export function NoteCitationPopover({
  document: doc,
  citationId,
  anchor,
  onClose,
}: NoteCitationPopoverProps) {
  const { notes, createNote, updateNote, linkNoteCitation, removeNoteCitation } = useApp();
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const citation = doc.noteCitations?.[citationId];
  const linkedNote = citation?.noteId
    ? notes.find((n) => n.id === citation.noteId && !n.deletedAt)
    : undefined;

  const [mode, setMode] = useState<'view' | 'edit' | 'assign'>(linkedNote ? 'view' : 'assign');
  const [assignTab, setAssignTab] = useState<'new' | 'attach'>('new');
  const [newHeader, setNewHeader] = useState('');
  const [newContent, setNewContent] = useState('');
  const [editHeader, setEditHeader] = useState('');
  const [editContent, setEditContent] = useState('');
  const [attachQuery, setAttachQuery] = useState('');
  const [attachListOpen, setAttachListOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragPos, setDragPos] = useState<{ left: number; top: number } | null>(null);
  const dragStateRef = useRef<{
    startX: number;
    startY: number;
    origLeft: number;
    origTop: number;
    width: number;
  } | null>(null);

  useEffect(() => {
    setMode(linkedNote ? 'view' : 'assign');
    setAssignTab('new');
    setNewHeader('');
    setNewContent('');
    setAttachQuery('');
    setAttachListOpen(false);
    setDragPos(null);
    dragStateRef.current = null;
  }, [citationId, linkedNote?.id]);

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
    if ((e.target as HTMLElement).closest('button')) {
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
    let left = anchor.left;
    if (left + width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - width - 12);
    }
    if (left < 12) {
      left = 12;
    }

    const preferBelow = anchor.bottom + 8;
    const spaceBelow = window.innerHeight - anchor.bottom - 16;
    if (spaceBelow >= 220 || anchor.top < 240) {
      return {
        left: `${Math.round(left)}px`,
        top: `${Math.round(Math.min(preferBelow, Math.max(12, window.innerHeight - 160)))}px`,
      };
    }

    return {
      left: `${Math.round(left)}px`,
      bottom: `${Math.round(Math.max(12, window.innerHeight - anchor.top + 8))}px`,
    };
  }, [anchor, dragPos]);

  const attachMatches = useMemo(() => {
    const q = attachQuery.trim().toLowerCase();
    if (!q && !attachListOpen) {
      return [];
    }
    const list = q
      ? notes.filter(
          (n) =>
            n.header.toLowerCase().includes(q) || n.content.toLowerCase().includes(q),
        )
      : notes;
    return list.slice(0, 20);
  }, [attachListOpen, attachQuery, notes]);

  const handleSaveNewAndAttach = async () => {
    if (!newHeader.trim()) {
      return;
    }
    setSaving(true);
    try {
      const created = await createNote({
        header: newHeader,
        content: newContent,
      });
      await linkNoteCitation(doc.id, citationId, created.id);
      setMode('view');
    } finally {
      setSaving(false);
    }
  };

  const handleAttachExisting = async (noteId: string) => {
    setSaving(true);
    try {
      await linkNoteCitation(doc.id, citationId, noteId);
      setAttachListOpen(false);
      setAttachQuery('');
      setMode('view');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!linkedNote || !editHeader.trim()) {
      return;
    }
    setSaving(true);
    try {
      await updateNote({
        id: linkedNote.id,
        header: editHeader,
        content: editContent,
      });
      setMode('view');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveCitation = async () => {
    setSaving(true);
    try {
      await removeNoteCitation(doc.id, citationId);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const headerTitle =
    mode === 'view' && linkedNote
      ? linkedNote.header
      : mode === 'edit' && linkedNote
        ? 'Edit Note'
        : 'Note Citation';

  return (
    <div
      ref={popoverRef}
      className={styles.popover}
      style={positionStyle}
      role="dialog"
      aria-label={headerTitle}
    >
      <div
        className={styles.header}
        data-testid="note-popover-drag-handle"
        onPointerDown={handleHeaderPointerDown}
      >
        <div className={styles.wordGroup}>
          <span className={styles.dragGrip} aria-hidden="true">
            ⋮⋮
          </span>
          <span className={styles.surface}>{headerTitle}</span>
        </div>
        <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>

      {mode === 'view' && linkedNote && (
        <div>
          <div className={styles.section}>
            <div className={styles.label}>Content</div>
            <p className={styles.value}>{linkedNote.content || '—'}</p>
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => {
                setEditHeader(linkedNote.header);
                setEditContent(linkedNote.content);
                setMode('edit');
              }}
            >
              Edit
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => {
                setAssignTab('attach');
                setAttachQuery('');
                setAttachListOpen(false);
                setMode('assign');
              }}
            >
              Change Note
            </button>
            <button
              type="button"
              className={styles.dangerBtn}
              disabled={saving}
              onClick={() => void handleRemoveCitation()}
            >
              Remove Citation
            </button>
          </div>
        </div>
      )}

      {mode === 'edit' && linkedNote && (
        <div>
          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor="note-pop-edit-header">
              Header
            </label>
            <input
              id="note-pop-edit-header"
              type="text"
              className={styles.input}
              autoComplete="off"
              value={editHeader}
              onChange={(e) => setEditHeader(e.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor="note-pop-edit-content">
              Content
            </label>
            <textarea
              id="note-pop-edit-content"
              className={styles.textarea}
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
            />
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={saving || !editHeader.trim()}
              onClick={() => void handleSaveEdit()}
            >
              Save
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => setMode('view')}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {mode === 'assign' && (
        <div>
          <div className={styles.tabRow}>
            <button
              type="button"
              className={assignTab === 'new' ? styles.tabBtnActive : styles.tabBtn}
              onClick={() => setAssignTab('new')}
            >
              New Note
            </button>
            <button
              type="button"
              className={assignTab === 'attach' ? styles.tabBtnActive : styles.tabBtn}
              onClick={() => setAssignTab('attach')}
            >
              Attach Existing Note
            </button>
          </div>

          {assignTab === 'new' ? (
            <div>
              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor="note-pop-new-header">
                  Header
                </label>
                <input
                  id="note-pop-new-header"
                  type="text"
                  className={styles.input}
                  autoComplete="off"
                  value={newHeader}
                  onChange={(e) => setNewHeader(e.target.value)}
                />
              </div>
              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor="note-pop-new-content">
                  Content
                </label>
                <textarea
                  id="note-pop-new-content"
                  className={styles.textarea}
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                />
              </div>
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={saving || !newHeader.trim()}
                  onClick={() => void handleSaveNewAndAttach()}
                >
                  Save &amp; Attach
                </button>
                {linkedNote && (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => setMode('view')}
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  className={styles.dangerBtn}
                  disabled={saving}
                  onClick={() => void handleRemoveCitation()}
                >
                  Remove Citation
                </button>
              </div>
            </div>
          ) : (
            <div>
              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor="note-pop-attach-search">
                  Search Notes
                </label>
                <div className={styles.comboRow}>
                  <input
                    id="note-pop-attach-search"
                    type="text"
                    className={styles.input}
                    autoComplete="off"
                    value={attachQuery}
                    onChange={(e) => setAttachQuery(e.target.value)}
                  />
                  <button
                    type="button"
                    className={styles.comboToggleBtn}
                    aria-label="Toggle Notes List"
                    aria-expanded={attachListOpen}
                    onClick={() => setAttachListOpen((prev) => !prev)}
                  >
                    {attachListOpen ? '▴' : '▾'}
                  </button>
                </div>
                {(attachListOpen || attachQuery.trim().length > 0) && (
                  <div className={styles.pickerResults}>
                    {attachMatches.length === 0 ? (
                      <div className={styles.emptyNote}>No matching notes.</div>
                    ) : (
                      attachMatches.map((note) => (
                        <div key={note.id} className={styles.pickerRow}>
                          <span className={styles.pickerInfo}>
                            <strong>{note.header}</strong>
                            {note.content ? ` — ${note.content}` : ''}
                          </span>
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            disabled={saving}
                            onClick={() => void handleAttachExisting(note.id)}
                          >
                            Attach
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
              <div className={styles.actions}>
                {linkedNote && (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => setMode('view')}
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  className={styles.dangerBtn}
                  disabled={saving}
                  onClick={() => void handleRemoveCitation()}
                >
                  Remove Citation
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
