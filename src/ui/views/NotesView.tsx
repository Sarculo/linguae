import { useMemo, useState } from 'react';
import { useApp } from '../state/AppContext';
import styles from './NotesView.module.css';

export function NotesView() {
  const { notes, texts, createNote, updateNote, deleteNote } = useApp();
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [isNew, setIsNew] = useState(false);
  const [editHeader, setEditHeader] = useState('');
  const [editContent, setEditContent] = useState('');

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) {
      return notes;
    }
    return notes.filter(
      (n) =>
        n.header.toLowerCase().includes(q) || n.content.toLowerCase().includes(q),
    );
  }, [notes, search]);

  const effectiveSelected = useMemo(() => {
    if (selectedId) {
      const found = filteredNotes.find((n) => n.id === selectedId);
      if (found) {
        return found;
      }
    }
    return filteredNotes[0] ?? null;
  }, [filteredNotes, selectedId]);

  const citationCount = useMemo(() => {
    if (!effectiveSelected) {
      return 0;
    }
    let count = 0;
    for (const doc of texts) {
      for (const cit of Object.values(doc.noteCitations ?? {})) {
        if (cit.noteId === effectiveSelected.id) {
          count++;
        }
      }
    }
    return count;
  }, [effectiveSelected, texts]);

  const beginNew = () => {
    setIsNew(true);
    setEditing(true);
    setEditHeader('');
    setEditContent('');
  };

  const beginEdit = () => {
    if (!effectiveSelected) {
      return;
    }
    setIsNew(false);
    setEditing(true);
    setEditHeader(effectiveSelected.header);
    setEditContent(effectiveSelected.content);
  };

  const handleSave = async () => {
    if (!editHeader.trim()) {
      return;
    }
    if (isNew) {
      const created = await createNote({
        header: editHeader,
        content: editContent,
      });
      setSelectedId(created.id);
    } else if (effectiveSelected) {
      await updateNote({
        id: effectiveSelected.id,
        header: editHeader,
        content: editContent,
      });
    }
    setEditing(false);
    setIsNew(false);
  };

  const handleDelete = async () => {
    if (!effectiveSelected) {
      return;
    }
    const id = effectiveSelected.id;
    await deleteNote(id);
    if (selectedId === id) {
      setSelectedId(null);
    }
    setEditing(false);
    setIsNew(false);
  };

  return (
    <section className={styles.container}>
      <div className={styles.header}>
        <h1 className={styles.title}>Notes</h1>
        <button type="button" className={styles.primaryBtn} onClick={beginNew}>
          New Note
        </button>
      </div>

      <div className={styles.toolbar}>
        <input
          type="search"
          className={styles.searchInput}
          placeholder="Search Notes…"
          aria-label="Search Notes"
          autoComplete="off"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className={styles.layout}>
        <div className={styles.listPanel}>
          {filteredNotes.length === 0 ? (
            <div className={styles.empty}>No notes yet.</div>
          ) : (
            filteredNotes.map((note) => (
              <button
                key={note.id}
                type="button"
                className={`${styles.listRow} ${
                  effectiveSelected?.id === note.id && !isNew ? styles.listRowActive : ''
                }`}
                onClick={() => {
                  setSelectedId(note.id);
                  setEditing(false);
                  setIsNew(false);
                }}
              >
                <span className={styles.rowHeader}>{note.header}</span>
                <span className={styles.rowSnippet}>{note.content || '—'}</span>
              </button>
            ))
          )}
        </div>

        <div className={styles.detailPanel}>
          {editing ? (
            <div>
              <h2 className={styles.noteHeading}>{isNew ? 'New Note' : 'Edit Note'}</h2>
              <div className={styles.section}>
                <label className={styles.label} htmlFor="note-header">
                  Header
                </label>
                <input
                  id="note-header"
                  type="text"
                  className={styles.input}
                  autoComplete="off"
                  value={editHeader}
                  onChange={(e) => setEditHeader(e.target.value)}
                />
              </div>
              <div className={styles.section}>
                <label className={styles.label} htmlFor="note-content">
                  Content
                </label>
                <textarea
                  id="note-content"
                  className={styles.textarea}
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                />
              </div>
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={!editHeader.trim()}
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
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : effectiveSelected ? (
            <div>
              <h2 className={styles.noteHeading}>{effectiveSelected.header}</h2>
              <div className={styles.section}>
                <div className={styles.label}>Content</div>
                <p className={styles.value}>{effectiveSelected.content || '—'}</p>
              </div>
              <div className={styles.meta}>
                Cited in {citationCount} {citationCount === 1 ? 'place' : 'places'} · Updated{' '}
                {new Date(effectiveSelected.updatedAt).toLocaleString()}
              </div>
              <div className={styles.actions}>
                <button type="button" className={styles.primaryBtn} onClick={beginEdit}>
                  Edit
                </button>
                <button
                  type="button"
                  className={styles.dangerBtn}
                  onClick={() => void handleDelete()}
                >
                  Delete
                </button>
              </div>
            </div>
          ) : (
            <div className={styles.empty}>Select a note or click New Note to create one.</div>
          )}
        </div>
      </div>
    </section>
  );
}
