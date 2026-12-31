import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  applyDictionaryImport,
  createEmptyDictionaryFile,
  DictionaryProviderRegistry,
  downloadStarDictPack,
  insertNoteCitationAtPlainOffset,
  nextAnnotationId,
  nextNoteCitationId,
  normalizeHeadwordDisplay,
  normalizeHeadwordKey,
  normalizeLanguageCode,
  parseAnnotatedTextFile,
  parseDictionaryBatchFile,
  parseNotesBatchFile,
  removeAnnotationFromMarkup,
  removeNoteCitationFromMarkup,
  resolveLocalConflict,
  runSync,
  StarDictProvider,
  WebDavSyncBackend,
  WiktionaryProvider,
  wrapPlainTextRangeInMarkup,
  type ConflictResolution,
  type DictionaryEntry,
  type DictionaryFile,
  type LanguageCode,
  type LocalConflict,
  type NoteItem,
  type SyncReport,
  type TextAnnotation,
  type TextDocument,
  type ValidationIssue,
} from '../../core';
import {
  DEFAULT_APP_SETTINGS,
  FetchHttp,
  IndexedDbStorage,
  isTauriRuntime,
  TauriHttp,
  TauriStorage,
  TauriUpdater,
  type AppSettings,
  type PlatformHttp,
  type PlatformStorage,
  type StarDictCachePack,
  type UpdateCheckResult,
} from '../../platform';
import { SAMPLE_GERMAN_LINGUAE_MD } from './sampleData';

export interface TextImportOutcome {
  ok: boolean;
  document?: TextDocument;
  issues: ValidationIssue[];
  addedEntries: number;
  detailsFilled: number;
  unchangedEntries: number;
  conflictsFlagged: number;
  notesAdded: number;
}

export interface DictImportOutcome {
  ok: boolean;
  language?: LanguageCode;
  issues: ValidationIssue[];
  addedEntries: number;
  detailsFilled: number;
  unchangedEntries: number;
  conflictsFlagged: number;
}

export interface NotesImportOutcome {
  ok: boolean;
  issues: ValidationIssue[];
  notesAdded: number;
  notesUnchanged: number;
}

export interface UpsertAnnotationInput {
  textId: string;
  annotationId?: string;
  wrapRange?: { start: number; end: number };
  lemma?: string;
  fallbackHeadword?: string;
  explanation?: string;
  here?: string;
  details?: string;
}

export type SyncStatus = 'idle' | 'syncing' | 'error';
export type UpdateStatus = 'idle' | 'checking' | 'installing' | 'error';

export interface AppContextValue {
  ready: boolean;
  storage: PlatformStorage;
  http: PlatformHttp;
  texts: TextDocument[];
  dictionaries: Record<LanguageCode, DictionaryFile>;
  notes: NoteItem[];
  conflicts: LocalConflict[];
  settings: AppSettings;
  webdavPassword: string;
  githubToken: string;
  appVersion: string;
  canSelfUpdate: boolean;
  updateInfo: UpdateCheckResult | null;
  updateStatus: UpdateStatus;
  updateMessage: string | null;
  updateError: string | null;
  stardictPacks: StarDictCachePack[];
  dictionaryRegistry: DictionaryProviderRegistry;
  syncStatus: SyncStatus;
  syncReport: SyncReport | null;
  syncError: string | null;

  refreshAll: () => Promise<void>;
  createText: (input: {
    title: string;
    language: string;
    bodyMarkup: string;
    tags?: string[];
    source?: string;
  }) => Promise<TextDocument>;
  saveText: (doc: TextDocument) => Promise<void>;
  deleteText: (id: string) => Promise<void>;
  loadSampleText: () => Promise<TextImportOutcome>;

  importAnnotatedText: (raw: string, sourceLabel: string) => Promise<TextImportOutcome>;
  importDictionaryBatch: (
    raw: string,
    sourceLabel: string,
    format?: 'yaml' | 'json' | 'auto',
  ) => Promise<DictImportOutcome>;
  importNotesBatch: (
    raw: string,
    sourceLabel: string,
    format?: 'yaml' | 'json' | 'auto',
  ) => Promise<NotesImportOutcome>;

  upsertAnnotation: (input: UpsertAnnotationInput) => Promise<{ ok: boolean; error?: string; annotationId?: string }>;
  removeAnnotation: (textId: string, annotationId: string) => Promise<void>;

  upsertDictionaryEntry: (input: {
    language: LanguageCode;
    headword: string;
    explanation: string;
    details?: string;
    previousKey?: string;
  }) => Promise<void>;
  deleteDictionaryEntry: (language: LanguageCode, normalizedKey: string) => Promise<void>;
  resolveConflict: (conflictId: string, resolution: ConflictResolution) => Promise<void>;

  createNote: (input: { header: string; content: string }) => Promise<NoteItem>;
  updateNote: (input: { id: string; header: string; content: string }) => Promise<NoteItem | null>;
  deleteNote: (id: string) => Promise<void>;
  insertNoteCitation: (
    textId: string,
    plainOffset: number,
  ) => Promise<{ ok: boolean; citationId?: string; error?: string }>;
  linkNoteCitation: (textId: string, citationId: string, noteId: string) => Promise<void>;
  removeNoteCitation: (textId: string, citationId: string) => Promise<void>;

  saveSettings: (next: AppSettings, password?: string, githubToken?: string) => Promise<void>;
  testWebDavConnection: (
    settingsOverride?: AppSettings,
    passwordOverride?: string,
  ) => Promise<{ ok: boolean; status: number; message: string }>;
  syncNow: () => Promise<SyncReport | null>;

  checkForUpdates: () => Promise<UpdateCheckResult | null>;
  installUpdate: () => Promise<void>;

  listRemoteStarDictPacks: () => Promise<string[]>;
  downloadStarDict: (packName: string, language?: LanguageCode) => Promise<StarDictCachePack>;
  removeStarDict: (packName: string) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export interface AppProviderProps {
  children: ReactNode;
  storage?: PlatformStorage;
  http?: PlatformHttp;
}

export function AppProvider({ children, storage: injectedStorage, http: injectedHttp }: AppProviderProps) {
  const storage = useMemo(
    () => injectedStorage ?? (isTauriRuntime() ? new TauriStorage() : new IndexedDbStorage()),
    [injectedStorage],
  );
  const http = useMemo(
    () => injectedHttp ?? (isTauriRuntime() ? new TauriHttp() : new FetchHttp()),
    [injectedHttp],
  );
  const canSelfUpdate = useMemo(() => isTauriRuntime(), []);
  const updater = useMemo(() => (canSelfUpdate ? new TauriUpdater() : null), [canSelfUpdate]);

  const [ready, setReady] = useState(false);
  const [texts, setTexts] = useState<TextDocument[]>([]);
  const [dictionaries, setDictionaries] = useState<Record<LanguageCode, DictionaryFile>>({});
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [conflicts, setConflicts] = useState<LocalConflict[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [webdavPassword, setWebdavPassword] = useState('');
  const [githubToken, setGithubToken] = useState('');
  const [appVersion, setAppVersion] = useState('1.1.1');
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>('idle');
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [stardictPacks, setStardictPacks] = useState<StarDictCachePack[]>([]);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncReport, setSyncReport] = useState<SyncReport | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    const [
      nextTexts,
      dictList,
      nextNotes,
      nextConflicts,
      nextSettings,
      nextPassword,
      nextToken,
      nextPacks,
    ] = await Promise.all([
      storage.listTexts(false),
      storage.listDictionaries(),
      storage.listNotes(false),
      storage.listConflicts(),
      storage.getSettings(),
      storage.getWebDavPassword(),
      storage.getGithubToken(),
      storage.listStarDictPacks(),
    ]);

    const dictMap: Record<LanguageCode, DictionaryFile> = {};
    for (const dict of dictList) {
      dictMap[normalizeLanguageCode(dict.language)] = dict;
    }

    setTexts(nextTexts);
    setDictionaries(dictMap);
    setNotes(nextNotes);
    setConflicts(nextConflicts);
    setSettings(nextSettings);
    setWebdavPassword(nextPassword);
    setGithubToken(nextToken);
    setStardictPacks(nextPacks);
    setReady(true);
  }, [storage]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Background startup update check on desktop Tauri runtime (silently ignores offline errors)
  useEffect(() => {
    if (!updater || !ready) {
      return;
    }
    void updater
      .getAppVersion()
      .then((ver) => setAppVersion(ver))
      .catch(() => {});

    if (!settings.autoCheckUpdates) {
      return;
    }
    let cancelled = false;
    void updater
      .checkForUpdate()
      .then((res) => {
        if (!cancelled) {
          setUpdateInfo(res);
        }
      })
      .catch(() => {
        // Silent on startup when offline or unauthenticated
      });
    return () => {
      cancelled = true;
    };
  }, [ready, settings.autoCheckUpdates, updater]);

  const dictionaryRegistry = useMemo(() => {
    const registry = new DictionaryProviderRegistry();
    if (settings.wiktionaryEnabled) {
      registry.register(new WiktionaryProvider(http));
    }
    for (const pack of stardictPacks) {
      registry.register(new StarDictProvider(pack));
    }
    return registry;
  }, [http, settings.wiktionaryEnabled, stardictPacks]);

  const createText = useCallback(
    async (input: {
      title: string;
      language: string;
      bodyMarkup: string;
      tags?: string[];
      source?: string;
    }): Promise<TextDocument> => {
      const now = new Date().toISOString();
      const doc: TextDocument = {
        schemaVersion: 1,
        id: crypto.randomUUID(),
        title: input.title.trim(),
        language: normalizeLanguageCode(input.language),
        bodyMarkup: input.bodyMarkup,
        annotations: {},
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      if (input.tags && input.tags.length > 0) {
        doc.tags = input.tags;
      }
      if (input.source && input.source.trim().length > 0) {
        doc.source = input.source.trim();
      }
      await storage.putText(doc, { markDirty: true });
      await refreshAll();
      return doc;
    },
    [storage, refreshAll],
  );

  const saveText = useCallback(
    async (doc: TextDocument) => {
      const updated: TextDocument = {
        ...doc,
        language: normalizeLanguageCode(doc.language),
        updatedAt: new Date().toISOString(),
      };
      await storage.putText(updated, { markDirty: true });
      await refreshAll();
    },
    [storage, refreshAll],
  );

  const deleteText = useCallback(
    async (id: string) => {
      await storage.deleteText(id);
      await refreshAll();
    },
    [storage, refreshAll],
  );

  const importAnnotatedText = useCallback(
    async (raw: string, sourceLabel: string): Promise<TextImportOutcome> => {
      const now = new Date().toISOString();
      const parsed = parseAnnotatedTextFile(raw, { now });
      if (!parsed.ok || !parsed.document) {
        return {
          ok: false,
          issues: parsed.issues,
          addedEntries: 0,
          detailsFilled: 0,
          unchangedEntries: 0,
          conflictsFlagged: 0,
          notesAdded: 0,
        };
      }

      const lang = parsed.document.language;
      const existingDict =
        (await storage.getDictionary(lang)) ?? createEmptyDictionaryFile(lang, now);
      const mergeResult = applyDictionaryImport(existingDict, parsed.proposedDictionaryEntries, {
        sourceLabel: sourceLabel || parsed.document.title,
        now,
      });

      let notesAdded = 0;
      let docToSave: TextDocument = parsed.document;
      if (parsed.proposedNotes.length > 0) {
        const existingNotes = await storage.listNotes(false);
        const nextCitations = { ...(docToSave.noteCitations ?? {}) };
        for (const pn of parsed.proposedNotes) {
          const match = existingNotes.find(
            (n) =>
              n.header.trim().toLowerCase() === pn.header.trim().toLowerCase() &&
              n.content.trim() === pn.content.trim(),
          );
          let noteId: string;
          if (match) {
            noteId = match.id;
          } else {
            const newNote: NoteItem = {
              schemaVersion: 1,
              id: crypto.randomUUID(),
              header: pn.header,
              content: pn.content,
              createdAt: now,
              updatedAt: now,
              deletedAt: null,
            };
            await storage.putNote(newNote, { markDirty: true });
            existingNotes.push(newNote);
            noteId = newNote.id;
            notesAdded++;
          }
          const prevCit = nextCitations[pn.citationId];
          nextCitations[pn.citationId] = {
            noteId,
            createdAt: prevCit?.createdAt ?? now,
            updatedAt: now,
          };
        }
        docToSave = { ...docToSave, noteCitations: nextCitations };
      }

      await storage.putText(docToSave, { markDirty: true });
      if (mergeResult.summary.added > 0 || mergeResult.summary.detailsFilled > 0) {
        await storage.putDictionary(mergeResult.dictionary, { markDirty: true });
      }
      if (mergeResult.newConflicts.length > 0) {
        await storage.addConflicts(mergeResult.newConflicts);
      }

      await refreshAll();
      return {
        ok: true,
        document: docToSave,
        issues: parsed.issues,
        addedEntries: mergeResult.summary.added,
        detailsFilled: mergeResult.summary.detailsFilled,
        unchangedEntries: mergeResult.summary.unchanged,
        conflictsFlagged: mergeResult.summary.conflicts,
        notesAdded,
      };
    },
    [storage, refreshAll],
  );

  const importNotesBatch = useCallback(
    async (
      raw: string,
      _sourceLabel: string,
      format: 'yaml' | 'json' | 'auto' = 'auto',
    ): Promise<NotesImportOutcome> => {
      const now = new Date().toISOString();
      const parsed = parseNotesBatchFile(raw, { format });
      if (!parsed.ok) {
        return {
          ok: false,
          issues: parsed.issues,
          notesAdded: 0,
          notesUnchanged: 0,
        };
      }

      const existingNotes = await storage.listNotes(false);
      let notesAdded = 0;
      let notesUnchanged = 0;
      for (const pn of parsed.notes) {
        const match = existingNotes.find(
          (n) =>
            n.header.trim().toLowerCase() === pn.header.trim().toLowerCase() &&
            n.content.trim() === pn.content.trim(),
        );
        if (match) {
          notesUnchanged++;
          continue;
        }
        const newNote: NoteItem = {
          schemaVersion: 1,
          id: crypto.randomUUID(),
          header: pn.header,
          content: pn.content,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        };
        await storage.putNote(newNote, { markDirty: true });
        existingNotes.push(newNote);
        notesAdded++;
      }

      await refreshAll();
      return {
        ok: true,
        issues: parsed.issues,
        notesAdded,
        notesUnchanged,
      };
    },
    [storage, refreshAll],
  );

  const importDictionaryBatch = useCallback(
    async (
      raw: string,
      sourceLabel: string,
      format: 'yaml' | 'json' | 'auto' = 'auto',
    ): Promise<DictImportOutcome> => {
      const now = new Date().toISOString();
      const parsed = parseDictionaryBatchFile(raw, { format });
      if (!parsed.ok || !parsed.language) {
        return {
          ok: false,
          issues: parsed.issues,
          addedEntries: 0,
          detailsFilled: 0,
          unchangedEntries: 0,
          conflictsFlagged: 0,
        };
      }

      const existingDict =
        (await storage.getDictionary(parsed.language)) ??
        createEmptyDictionaryFile(parsed.language, now);
      const mergeResult = applyDictionaryImport(existingDict, parsed.entries, {
        sourceLabel,
        now,
      });

      if (mergeResult.summary.added > 0 || mergeResult.summary.detailsFilled > 0) {
        await storage.putDictionary(mergeResult.dictionary, { markDirty: true });
      }
      if (mergeResult.newConflicts.length > 0) {
        await storage.addConflicts(mergeResult.newConflicts);
      }

      await refreshAll();
      return {
        ok: true,
        language: parsed.language,
        issues: parsed.issues,
        addedEntries: mergeResult.summary.added,
        detailsFilled: mergeResult.summary.detailsFilled,
        unchangedEntries: mergeResult.summary.unchanged,
        conflictsFlagged: mergeResult.summary.conflicts,
      };
    },
    [storage, refreshAll],
  );

  const loadSampleText = useCallback(async () => {
    return importAnnotatedText(SAMPLE_GERMAN_LINGUAE_MD, 'sample-der-spaziergang.linguae.md');
  }, [importAnnotatedText]);

  const upsertAnnotation = useCallback(
    async (
      input: UpsertAnnotationInput,
    ): Promise<{ ok: boolean; error?: string; annotationId?: string }> => {
      const doc = await storage.getText(input.textId);
      if (!doc) {
        return { ok: false, error: 'Text not found.' };
      }

      const now = new Date().toISOString();
      let annotationId = input.annotationId;
      let nextBodyMarkup = doc.bodyMarkup;

      if (!annotationId) {
        if (!input.wrapRange) {
          return { ok: false, error: 'No text range selected for new annotation.' };
        }
        annotationId = nextAnnotationId(doc.annotations);
        const wrapped = wrapPlainTextRangeInMarkup(
          doc.bodyMarkup,
          input.wrapRange.start,
          input.wrapRange.end,
          annotationId,
        );
        if (!wrapped.ok) {
          return { ok: false, error: wrapped.error };
        }
        nextBodyMarkup = wrapped.bodyMarkup;
      }

      const rawLemma = input.lemma?.trim() || input.fallbackHeadword?.trim() || '';
      const lemmaKey = rawLemma ? normalizeHeadwordKey(rawLemma, doc.language) : undefined;
      const here = input.here?.trim();
      const prevAnn = doc.annotations[annotationId];

      const nextAnnotation: TextAnnotation = {
        createdAt: prevAnn?.createdAt ?? now,
        updatedAt: now,
      };
      if (lemmaKey) {
        nextAnnotation.lemma = lemmaKey;
      }
      if (here) {
        nextAnnotation.here = here;
      }

      await storage.putText(
        {
          ...doc,
          bodyMarkup: nextBodyMarkup,
          annotations: {
            ...doc.annotations,
            [annotationId]: nextAnnotation,
          },
          updatedAt: now,
        },
        { markDirty: true },
      );

      // Update Personal Dictionary entry when lemma is linked and explanation/details are provided
      if (rawLemma && lemmaKey) {
        const explanation = input.explanation?.trim();
        const details = input.details?.trim();
        const existingDict =
          (await storage.getDictionary(doc.language)) ??
          createEmptyDictionaryFile(doc.language, now);
        const existingEntry = existingDict.entries[lemmaKey];
        const shouldWrite =
          explanation !== undefined || details !== undefined || existingEntry === undefined;

        if (shouldWrite) {
          const nextExplanation =
            explanation !== undefined ? explanation : (existingEntry?.explanation ?? '');
          if (
            nextExplanation.length > 0 ||
            existingEntry !== undefined ||
            (details !== undefined && details.length > 0)
          ) {
            const nextEntry: DictionaryEntry = {
              headword: existingEntry?.headword ?? normalizeHeadwordDisplay(rawLemma),
              explanation: nextExplanation,
              createdAt: existingEntry?.createdAt ?? now,
              updatedAt: now,
              deletedAt: null,
            };
            const mergedDetails =
              details !== undefined ? details : existingEntry?.details;
            if (mergedDetails && mergedDetails.trim().length > 0) {
              nextEntry.details = mergedDetails.trim();
            }

            await storage.putDictionary(
              {
                ...existingDict,
                entries: {
                  ...existingDict.entries,
                  [lemmaKey]: nextEntry,
                },
                updatedAt: now,
              },
              { markDirty: true },
            );
          }
        }
      }

      await refreshAll();
      return { ok: true, annotationId };
    },
    [storage, refreshAll],
  );

  const removeAnnotation = useCallback(
    async (textId: string, annotationId: string) => {
      const doc = await storage.getText(textId);
      if (!doc) {
        return;
      }
      const nextAnnotations = { ...doc.annotations };
      delete nextAnnotations[annotationId];
      const nextBodyMarkup = removeAnnotationFromMarkup(doc.bodyMarkup, annotationId);
      await storage.putText(
        {
          ...doc,
          bodyMarkup: nextBodyMarkup,
          annotations: nextAnnotations,
          updatedAt: new Date().toISOString(),
        },
        { markDirty: true },
      );
      await refreshAll();
    },
    [storage, refreshAll],
  );

  const createNote = useCallback(
    async (input: { header: string; content: string }): Promise<NoteItem> => {
      const now = new Date().toISOString();
      const note: NoteItem = {
        schemaVersion: 1,
        id: crypto.randomUUID(),
        header: input.header.trim(),
        content: input.content,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      await storage.putNote(note, { markDirty: true });
      await refreshAll();
      return note;
    },
    [storage, refreshAll],
  );

  const updateNote = useCallback(
    async (input: { id: string; header: string; content: string }): Promise<NoteItem | null> => {
      const existing = await storage.getNote(input.id);
      if (!existing) {
        return null;
      }
      const updated: NoteItem = {
        ...existing,
        header: input.header.trim(),
        content: input.content,
        updatedAt: new Date().toISOString(),
        deletedAt: null,
      };
      await storage.putNote(updated, { markDirty: true });
      await refreshAll();
      return updated;
    },
    [storage, refreshAll],
  );

  const deleteNote = useCallback(
    async (id: string) => {
      await storage.deleteNote(id);
      await refreshAll();
    },
    [storage, refreshAll],
  );

  const insertNoteCitation = useCallback(
    async (
      textId: string,
      plainOffset: number,
    ): Promise<{ ok: boolean; citationId?: string; error?: string }> => {
      const doc = await storage.getText(textId);
      if (!doc) {
        return { ok: false, error: 'Text not found.' };
      }
      const now = new Date().toISOString();
      const citationId = nextNoteCitationId(doc.noteCitations);
      const inserted = insertNoteCitationAtPlainOffset(doc.bodyMarkup, plainOffset, citationId);
      if (!inserted.ok) {
        return { ok: false, error: inserted.error };
      }
      await storage.putText(
        {
          ...doc,
          bodyMarkup: inserted.bodyMarkup,
          noteCitations: {
            ...(doc.noteCitations ?? {}),
            [citationId]: {
              createdAt: now,
              updatedAt: now,
            },
          },
          updatedAt: now,
        },
        { markDirty: true },
      );
      await refreshAll();
      return { ok: true, citationId };
    },
    [storage, refreshAll],
  );

  const linkNoteCitation = useCallback(
    async (textId: string, citationId: string, noteId: string) => {
      const doc = await storage.getText(textId);
      if (!doc) {
        return;
      }
      const now = new Date().toISOString();
      const prev = doc.noteCitations?.[citationId];
      await storage.putText(
        {
          ...doc,
          noteCitations: {
            ...(doc.noteCitations ?? {}),
            [citationId]: {
              noteId,
              createdAt: prev?.createdAt ?? now,
              updatedAt: now,
            },
          },
          updatedAt: now,
        },
        { markDirty: true },
      );
      await refreshAll();
    },
    [storage, refreshAll],
  );

  const removeNoteCitation = useCallback(
    async (textId: string, citationId: string) => {
      const doc = await storage.getText(textId);
      if (!doc) {
        return;
      }
      const nextNoteCitations = { ...(doc.noteCitations ?? {}) };
      delete nextNoteCitations[citationId];
      const nextBodyMarkup = removeNoteCitationFromMarkup(doc.bodyMarkup, citationId);
      await storage.putText(
        {
          ...doc,
          bodyMarkup: nextBodyMarkup,
          noteCitations: nextNoteCitations,
          updatedAt: new Date().toISOString(),
        },
        { markDirty: true },
      );
      await refreshAll();
    },
    [storage, refreshAll],
  );

  const upsertDictionaryEntry = useCallback(
    async (input: {
      language: LanguageCode;
      headword: string;
      explanation: string;
      details?: string;
      previousKey?: string;
    }) => {
      const lang = normalizeLanguageCode(input.language);
      const displayHeadword = normalizeHeadwordDisplay(input.headword);
      const key = normalizeHeadwordKey(displayHeadword, lang);
      if (!displayHeadword || !lang) {
        return;
      }

      const now = new Date().toISOString();
      const existingDict =
        (await storage.getDictionary(lang)) ?? createEmptyDictionaryFile(lang, now);
      const prevEntry =
        (input.previousKey ? existingDict.entries[input.previousKey] : undefined) ??
        existingDict.entries[key];

      const nextEntries = { ...existingDict.entries };
      if (input.previousKey && input.previousKey !== key && nextEntries[input.previousKey]) {
        nextEntries[input.previousKey] = {
          ...nextEntries[input.previousKey]!,
          updatedAt: now,
          deletedAt: now,
        };
      }

      const entry: DictionaryEntry = {
        headword: displayHeadword,
        explanation: input.explanation.trim(),
        createdAt: prevEntry?.createdAt ?? now,
        updatedAt: now,
        deletedAt: null,
      };
      const trimmedDetails = input.details?.trim();
      if (trimmedDetails) {
        entry.details = trimmedDetails;
      }
      nextEntries[key] = entry;

      await storage.putDictionary(
        {
          ...existingDict,
          entries: nextEntries,
          updatedAt: now,
        },
        { markDirty: true },
      );
      await refreshAll();
    },
    [storage, refreshAll],
  );

  const deleteDictionaryEntry = useCallback(
    async (language: LanguageCode, normalizedKey: string) => {
      const lang = normalizeLanguageCode(language);
      const existingDict = await storage.getDictionary(lang);
      if (!existingDict) {
        return;
      }
      const target = existingDict.entries[normalizedKey];
      if (!target) {
        return;
      }
      const now = new Date().toISOString();
      await storage.putDictionary(
        {
          ...existingDict,
          entries: {
            ...existingDict.entries,
            [normalizedKey]: {
              ...target,
              updatedAt: now,
              deletedAt: now,
            },
          },
          updatedAt: now,
        },
        { markDirty: true },
      );
      await refreshAll();
    },
    [storage, refreshAll],
  );

  const resolveConflictAction = useCallback(
    async (conflictId: string, resolution: ConflictResolution) => {
      const currentConflicts = await storage.listConflicts();
      const target = currentConflicts.find((c) => c.id === conflictId);
      if (!target) {
        return;
      }
      const now = new Date().toISOString();
      const existingDict =
        (await storage.getDictionary(target.language)) ??
        createEmptyDictionaryFile(target.language, now);
      const result = resolveLocalConflict(
        existingDict,
        currentConflicts,
        conflictId,
        resolution,
        now,
      );

      if (resolution.action !== 'keep_current') {
        await storage.putDictionary(result.dictionary, { markDirty: true });
      }
      await storage.replaceConflicts(result.conflicts);
      await refreshAll();
    },
    [storage, refreshAll],
  );

  const saveSettings = useCallback(
    async (next: AppSettings, password?: string, nextGithubToken?: string) => {
      await storage.putSettings(next);
      if (password !== undefined) {
        await storage.setWebDavPassword(password);
      }
      if (nextGithubToken !== undefined) {
        await storage.setGithubToken(nextGithubToken);
      }
      await refreshAll();
    },
    [storage, refreshAll],
  );

  const checkForUpdates = useCallback(async (): Promise<UpdateCheckResult | null> => {
    if (!updater) {
      setUpdateError('Self-update is available in the desktop app. The web/PWA version updates automatically via Service Worker.');
      setUpdateStatus('error');
      return null;
    }
    setUpdateStatus('checking');
    setUpdateError(null);
    setUpdateMessage(null);
    try {
      const res = await updater.checkForUpdate();
      setUpdateInfo(res);
      setUpdateStatus('idle');
      if (res.updateAvailable) {
        setUpdateMessage(`Update available: v${res.currentVersion} → v${res.latestVersion}.`);
      } else {
        setUpdateMessage(`Linguae v${res.currentVersion} is up to date.`);
      }
      return res;
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : String(err));
      setUpdateStatus('error');
      return null;
    }
  }, [updater]);

  const installUpdate = useCallback(async () => {
    if (!updater || !updateInfo || !updateInfo.updateAvailable) {
      return;
    }
    setUpdateStatus('installing');
    setUpdateError(null);
    setUpdateMessage('Downloading and verifying SHA-256 checksum…');
    try {
      const res = await updater.downloadAndInstallUpdate(updateInfo);
      setUpdateStatus('idle');
      setUpdateMessage(
        `${res.actionTaken} (SHA-256 verified: ${res.sha256Verified ? 'Yes' : 'Unavailable'})`,
      );
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : String(err));
      setUpdateStatus('error');
    }
  }, [updateInfo, updater]);

  const makeBackend = useCallback(
    (cfg: AppSettings, pwd: string) => {
      return new WebDavSyncBackend(http, {
        baseUrl: cfg.webdavUrl,
        rootPath: cfg.webdavRoot,
        stardictFolder: cfg.stardictFolder,
        username: cfg.webdavUsername,
        password: pwd,
      });
    },
    [http],
  );

  const testWebDavConnection = useCallback(
    async (settingsOverride?: AppSettings, passwordOverride?: string) => {
      const cfg = settingsOverride ?? (await storage.getSettings());
      const pwd = passwordOverride ?? (await storage.getWebDavPassword());
      if (!cfg.webdavUrl.trim()) {
        return { ok: false, status: 0, message: 'Enter a WebDAV server URL first.' };
      }
      const backend = makeBackend(cfg, pwd);
      return backend.testConnection();
    },
    [makeBackend, storage],
  );

  const syncNow = useCallback(async (): Promise<SyncReport | null> => {
    const cfg = await storage.getSettings();
    const pwd = await storage.getWebDavPassword();
    if (!cfg.webdavUrl.trim()) {
      setSyncError('Configure a WebDAV server URL in Settings before syncing.');
      setSyncStatus('error');
      return null;
    }

    setSyncStatus('syncing');
    setSyncError(null);
    try {
      const backend = makeBackend(cfg, pwd);
      const report = await runSync(storage, backend);
      setSyncReport(report);
      await storage.putSettings({ ...cfg, lastSyncedAt: report.syncedAt });
      if (report.errors.length > 0) {
        setSyncError(report.errors.join(' '));
        setSyncStatus('error');
      } else {
        setSyncStatus('idle');
      }
      await refreshAll();
      return report;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSyncError(msg);
      setSyncStatus('error');
      return null;
    }
  }, [makeBackend, refreshAll, storage]);

  const listRemoteStarDictPacks = useCallback(async () => {
    const cfg = await storage.getSettings();
    const pwd = await storage.getWebDavPassword();
    if (!cfg.webdavUrl.trim()) {
      throw new Error('Configure a WebDAV server URL first.');
    }
    const backend = makeBackend(cfg, pwd);
    return backend.listStarDictPackNames();
  }, [makeBackend, storage]);

  const downloadStarDict = useCallback(
    async (packName: string, language?: LanguageCode) => {
      const cfg = await storage.getSettings();
      const pwd = await storage.getWebDavPassword();
      const backend = makeBackend(cfg, pwd);
      const pack = await downloadStarDictPack(backend, storage, packName, language);
      await refreshAll();
      return pack;
    },
    [makeBackend, refreshAll, storage],
  );

  const removeStarDict = useCallback(
    async (packName: string) => {
      await storage.deleteStarDictPack(packName);
      await refreshAll();
    },
    [refreshAll, storage],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      storage,
      http,
      texts,
      dictionaries,
      notes,
      conflicts,
      settings,
      webdavPassword,
      githubToken,
      appVersion,
      canSelfUpdate,
      updateInfo,
      updateStatus,
      updateMessage,
      updateError,
      stardictPacks,
      dictionaryRegistry,
      syncStatus,
      syncReport,
      syncError,
      refreshAll,
      createText,
      saveText,
      deleteText,
      loadSampleText,
      importAnnotatedText,
      importDictionaryBatch,
      importNotesBatch,
      upsertAnnotation,
      removeAnnotation,
      upsertDictionaryEntry,
      deleteDictionaryEntry,
      resolveConflict: resolveConflictAction,
      createNote,
      updateNote,
      deleteNote,
      insertNoteCitation,
      linkNoteCitation,
      removeNoteCitation,
      saveSettings,
      testWebDavConnection,
      syncNow,
      checkForUpdates,
      installUpdate,
      listRemoteStarDictPacks,
      downloadStarDict,
      removeStarDict,
    }),
    [
      ready,
      storage,
      http,
      texts,
      dictionaries,
      notes,
      conflicts,
      settings,
      webdavPassword,
      githubToken,
      appVersion,
      canSelfUpdate,
      updateInfo,
      updateStatus,
      updateMessage,
      updateError,
      stardictPacks,
      dictionaryRegistry,
      syncStatus,
      syncReport,
      syncError,
      refreshAll,
      createText,
      saveText,
      deleteText,
      loadSampleText,
      importAnnotatedText,
      importDictionaryBatch,
      importNotesBatch,
      upsertAnnotation,
      removeAnnotation,
      upsertDictionaryEntry,
      deleteDictionaryEntry,
      resolveConflictAction,
      createNote,
      updateNote,
      deleteNote,
      insertNoteCitation,
      linkNoteCitation,
      removeNoteCitation,
      saveSettings,
      testWebDavConnection,
      syncNow,
      checkForUpdates,
      installUpdate,
      listRemoteStarDictPacks,
      downloadStarDict,
      removeStarDict,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside <AppProvider>');
  }
  return ctx;
}
