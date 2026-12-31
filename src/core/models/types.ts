/** ISO 639-1 (preferred) or BCP-47 language code, lowercased (e.g., "de", "fr", "en"). */
export type LanguageCode = string;

export interface TextNoteCitation {
  /** Linked NoteItem ID inside <webdav-root>/notes/<id>.json (optional until attached). */
  noteId?: string;
  createdAt: string;
  updatedAt: string;
}

/** Canonical text document synced to <webdav-root>/texts/<id>.json */
export interface TextDocument {
  schemaVersion: 1;
  id: string;
  title: string;
  language: LanguageCode;
  tags?: string[];
  source?: string;
  /**
   * Canonical body stored directly in {{surface|id}} markup (and [^id] footnote citations).
   * Zero character offsets; supports multi-word and discontiguous spans.
   */
  bodyMarkup: string;
  /** Keyed by annotation ID referenced in bodyMarkup. */
  annotations: Record<string, TextAnnotation>;
  /** Keyed by note citation ID referenced via [^id] in bodyMarkup. */
  noteCitations?: Record<string, TextNoteCitation>;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

/** Canonical general note synced to <webdav-root>/notes/<id>.json */
export interface NoteItem {
  schemaVersion: 1;
  id: string;
  header: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface TextAnnotation {
  /** Normalized headword linking into dictionaries/<language>.json (optional). */
  lemma?: string;
  /** Occurrence-specific contextual meaning (UI label: "Here:"). */
  here?: string;
  createdAt: string;
  updatedAt: string;
}

/** Canonical dictionary file synced to <webdav-root>/dictionaries/<lang>.json */
export interface DictionaryFile {
  schemaVersion: 1;
  language: LanguageCode;
  /** Keyed by normalized headword (trim + NFC + language-aware case normalization). */
  entries: Record<string, DictionaryEntry>;
  updatedAt: string;
}

export interface DictionaryEntry {
  /** Display form (preserves original casing, e.g., German "Gift"). */
  headword: string;
  /** Primary reusable meaning (UI label: "Explanation"). */
  explanation: string;
  /** Optional free-form Markdown/text for IPA, POS, morphology, examples, tags (UI label: "Details"). */
  details?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

/**
 * STRICTLY LOCAL-ONLY. Stored only in device-local storage.
 * MUST NEVER be serialized into WebDAV files or pushed by SyncBackend.
 */
export interface LocalConflict {
  id: string;
  language: LanguageCode;
  normalizedHeadword: string;
  displayHeadword: string;
  existingExplanation: string;
  existingDetails?: string;
  incomingExplanation: string;
  incomingDetails?: string;
  sourceLabel: string;
  detectedAt: string;
}

export interface SyncMeta {
  schemaVersion: 1;
  app: 'linguae';
  createdAt: string;
  updatedAt: string;
}

export interface DictionaryLookupResult {
  providerId: string;
  providerName: string;
  headword: string;
  partOfSpeech?: string;
  /** Plain-text/markdown snippet suitable for inserting into Explanation. */
  definition: string;
  /** Optional extra info suitable for Details (IPA, etymology, examples). */
  extra?: string;
}

export interface DictionaryProvider {
  readonly id: string;
  readonly name: string;
  readonly isOffline: boolean;
  supportsLanguage(language: LanguageCode): boolean;
  lookup(term: string, language: LanguageCode): Promise<DictionaryLookupResult[]>;
}

export type ValidationSeverity = 'error' | 'warning';

export interface ValidationIssue {
  severity: ValidationSeverity;
  code: string;
  message: string;
  line?: number;
  column?: number;
  annotationId?: string;
  headword?: string;
}

export interface ProposedDictionaryEntry {
  headword: string;
  explanation?: string;
  details?: string;
}

export interface ProposedNoteEntry {
  header: string;
  content: string;
}

export interface ProposedCitedNote {
  citationId: string;
  header: string;
  content: string;
}
