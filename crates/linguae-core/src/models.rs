use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub type LanguageCode = String;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TextNoteCitation {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TextDocument {
    pub schema_version: u32,
    pub id: String,
    pub title: String,
    pub language: LanguageCode,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tags: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    pub body_markup: String,
    pub annotations: BTreeMap<String, TextAnnotation>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub note_citations: BTreeMap<String, TextNoteCitation>,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NoteItem {
    pub schema_version: u32,
    pub id: String,
    pub header: String,
    pub content: String,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TextAnnotation {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lemma: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub here: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DictionaryFile {
    pub schema_version: u32,
    pub language: LanguageCode,
    pub entries: BTreeMap<String, DictionaryEntry>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DictionaryEntry {
    pub headword: String,
    pub explanation: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub deleted_at: Option<String>,
}

/// STRICTLY LOCAL-ONLY. Stored only in `local/conflicts.json`.
/// MUST NEVER be embedded into synced WebDAV files.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocalConflict {
    pub id: String,
    pub language: LanguageCode,
    pub normalized_headword: String,
    pub display_headword: String,
    pub existing_explanation: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub existing_details: Option<String>,
    pub incoming_explanation: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub incoming_details: Option<String>,
    pub source_label: String,
    pub detected_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncMeta {
    pub schema_version: u32,
    pub app: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DictionaryLookupResult {
    pub provider_id: String,
    pub provider_name: String,
    pub headword: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub part_of_speech: Option<String>,
    pub definition: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extra: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ValidationSeverity {
    Error,
    Warning,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ValidationIssue {
    pub severity: ValidationSeverity,
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub column: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub annotation_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub headword: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProposedDictionaryEntry {
    pub headword: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub explanation: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProposedNoteEntry {
    pub header: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProposedCitedNote {
    pub citation_id: String,
    pub header: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TextSyncRecord {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub etag: Option<String>,
    pub dirty: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_synced_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DictionarySyncRecord {
    pub language: LanguageCode,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub etag: Option<String>,
    pub dirty: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_synced_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NoteSyncRecord {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub etag: Option<String>,
    pub dirty: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_synced_at: Option<String>,
}

pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default)]
    pub webdav_url: String,
    #[serde(default = "default_webdav_root")]
    pub webdav_root: String,
    #[serde(default)]
    pub webdav_username: String,
    #[serde(default = "default_stardict_folder")]
    pub stardict_folder: String,
    #[serde(default)]
    pub show_highlights_by_default: bool,
    #[serde(default = "default_font_size")]
    pub font_size_px: u32,
    #[serde(default = "default_true")]
    pub wiktionary_enabled: bool,
    #[serde(default = "default_true")]
    pub auto_check_updates: bool,
    #[serde(default = "default_update_repo")]
    pub update_repo: String,
    #[serde(default = "default_annotate_phrase_shortcut")]
    pub annotate_phrase_shortcut: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_synced_at: Option<String>,
}

fn default_webdav_root() -> String {
    "/linguae/".to_string()
}

fn default_stardict_folder() -> String {
    "/linguae/stardict/".to_string()
}

fn default_font_size() -> u32 {
    19
}

fn default_true() -> bool {
    true
}

fn default_update_repo() -> String {
    "Sarculo/linguae".to_string()
}

fn default_annotate_phrase_shortcut() -> String {
    "Enter".to_string()
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            webdav_url: String::new(),
            webdav_root: default_webdav_root(),
            webdav_username: String::new(),
            stardict_folder: default_stardict_folder(),
            show_highlights_by_default: false,
            font_size_px: default_font_size(),
            wiktionary_enabled: true,
            auto_check_updates: true,
            update_repo: default_update_repo(),
            annotate_phrase_shortcut: default_annotate_phrase_shortcut(),
            last_synced_at: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StarDictCachePackMeta {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub language: Option<LanguageCode>,
    pub bookname: String,
    pub is_dict_dz: bool,
    pub is_idx_gz: bool,
    pub cached_at: String,
    pub byte_size: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StarDictCachePackWire {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub language: Option<LanguageCode>,
    pub bookname: String,
    pub ifo_text: String,
    pub idx_base64: String,
    pub dict_base64: String,
    pub is_dict_dz: bool,
    pub is_idx_gz: bool,
    pub cached_at: String,
    pub byte_size: usize,
}

pub fn now_iso_utc() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

pub const SAMPLE_GERMAN_LINGUAE_MD: &str = r#"---
title: Der Spaziergang
language: de
tags:
  - reading
  - everyday
source: Sample text
---

Er {{ging|1}} gestern los und {{fängt|2}} heute {{an|2}}, schneller zu laufen. Unterwegs traf er einen alten Freund, mit dem er noch lange über das Wetter sprach.

---annotations---
1:
  lemma: gehen
  here: Präteritum (simple past), 3rd person singular — "he went".
  explanation: to go; to walk
  details: |
    Irregular verb: gehen – ging – ist gegangen.
2:
  lemma: anfangen
  here: Separable verb "anfangen" (present tense, 3rd person singular) — "begins".
  explanation: to begin; to start
  details: |
    Separable prefix: an-. Past participle: angefangen.
"#;
