use crate::models::{
    now_iso_utc, AppSettings, DictionaryFile, DictionarySyncRecord, LocalConflict, NoteItem,
    NoteSyncRecord, StarDictCachePackMeta, StarDictCachePackWire, TextDocument, TextSyncRecord,
};
use crate::normalize::normalize_language_code;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::{de::DeserializeOwned, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

/// Local filesystem JSON storage shared by both the standalone desktop TUI/CLI
/// and the Tauri v2 native desktop shell.
///
/// Layout:
/// - `<data_dir>/texts/<id>.json`              (syncable)
/// - `<data_dir>/dictionaries/<lang>.json`     (syncable)
/// - `<data_dir>/local/conflicts.json`         (STRICTLY LOCAL-ONLY)
/// - `<data_dir>/local/sync_meta.json`         (STRICTLY LOCAL-ONLY)
/// - `<data_dir>/local/settings.json`          (STRICTLY LOCAL-ONLY)
/// - `<data_dir>/local/credentials.json`       (STRICTLY LOCAL-ONLY, 0600 on Unix)
/// - `<data_dir>/local/stardict/<pack>.json`   (STRICTLY LOCAL-ONLY)
#[derive(Debug, Clone)]
pub struct LocalFileStorage {
    root: PathBuf,
}

#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SyncMetaStore {
    #[serde(default)]
    texts: std::collections::BTreeMap<String, TextSyncRecord>,
    #[serde(default)]
    dictionaries: std::collections::BTreeMap<String, DictionarySyncRecord>,
    #[serde(default)]
    notes: std::collections::BTreeMap<String, NoteSyncRecord>,
}

#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct CredentialsStore {
    #[serde(default)]
    webdav_password: String,
    #[serde(default)]
    github_token: String,
}

impl LocalFileStorage {
    pub fn default_data_dir() -> PathBuf {
        dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("linguae")
    }

    pub fn open(root: PathBuf) -> Result<Self, String> {
        let storage = Self { root };
        storage.ensure_dirs()?;
        Ok(storage)
    }

    pub fn open_default() -> Result<Self, String> {
        Self::open(Self::default_data_dir())
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    fn texts_dir(&self) -> PathBuf {
        self.root.join("texts")
    }

    fn dicts_dir(&self) -> PathBuf {
        self.root.join("dictionaries")
    }

    fn notes_dir(&self) -> PathBuf {
        self.root.join("notes")
    }

    fn local_dir(&self) -> PathBuf {
        self.root.join("local")
    }

    fn stardict_dir(&self) -> PathBuf {
        self.local_dir().join("stardict")
    }

    fn ensure_dirs(&self) -> Result<(), String> {
        for dir in [
            self.texts_dir(),
            self.dicts_dir(),
            self.notes_dir(),
            self.local_dir(),
            self.stardict_dir(),
        ] {
            fs::create_dir_all(&dir).map_err(|e| format!("Failed to create {}: {e}", dir.display()))?;
        }
        Ok(())
    }

    fn write_json<T: Serialize>(&self, path: &Path, value: &T, secret: bool) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let bytes = serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?;
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, &bytes).map_err(|e| format!("Write {}: {e}", tmp.display()))?;
        #[cfg(unix)]
        if secret {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
        }
        #[cfg(not(unix))]
        let _ = secret;
        fs::rename(&tmp, path).map_err(|e| format!("Rename {}: {e}", path.display()))?;
        Ok(())
    }

    fn read_json_opt<T: DeserializeOwned>(&self, path: &Path) -> Result<Option<T>, String> {
        if !path.exists() {
            return Ok(None);
        }
        let bytes = fs::read(path).map_err(|e| format!("Read {}: {e}", path.display()))?;
        let parsed = serde_json::from_slice(&bytes)
            .map_err(|e| format!("Parse {}: {e}", path.display()))?;
        Ok(Some(parsed))
    }

    fn safe_file_stem(name: &str) -> String {
        name.chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' {
                    c
                } else {
                    '_'
                }
            })
            .collect()
    }

    // --- Texts ---
    pub fn list_texts(&self, include_deleted: bool) -> Result<Vec<TextDocument>, String> {
        let mut docs = Vec::new();
        for entry in fs::read_dir(self.texts_dir()).map_err(|e| e.to_string())? {
            let path = entry.map_err(|e| e.to_string())?.path();
            if path.extension().and_then(|s| s.to_str()) == Some("json") {
                if let Some(doc) = self.read_json_opt::<TextDocument>(&path)? {
                    if include_deleted || doc.deleted_at.is_none() {
                        docs.push(doc);
                    }
                }
            }
        }
        docs.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        Ok(docs)
    }

    pub fn get_text(&self, id: &str) -> Result<Option<TextDocument>, String> {
        let path = self
            .texts_dir()
            .join(format!("{}.json", Self::safe_file_stem(id)));
        self.read_json_opt(&path)
    }

    pub fn put_text(&self, doc: &TextDocument, mark_dirty: bool) -> Result<(), String> {
        let path = self
            .texts_dir()
            .join(format!("{}.json", Self::safe_file_stem(&doc.id)));
        self.write_json(&path, doc, false)?;
        if mark_dirty {
            let mut meta = self.load_sync_meta()?;
            let prev = meta.texts.get(&doc.id).cloned();
            meta.texts.insert(
                doc.id.clone(),
                TextSyncRecord {
                    id: doc.id.clone(),
                    etag: prev.as_ref().and_then(|r| r.etag.clone()),
                    dirty: true,
                    last_synced_at: prev.and_then(|r| r.last_synced_at),
                },
            );
            self.save_sync_meta(&meta)?;
        }
        Ok(())
    }

    pub fn delete_text(&self, id: &str, now_override: Option<&str>) -> Result<(), String> {
        let Some(mut doc) = self.get_text(id)? else {
            return Ok(());
        };
        let now = now_override.map(|s| s.to_string()).unwrap_or_else(now_iso_utc);
        doc.updated_at = now.clone();
        doc.deleted_at = Some(now);
        self.put_text(&doc, true)
    }

    // --- Dictionaries ---
    pub fn list_dictionaries(&self) -> Result<Vec<DictionaryFile>, String> {
        let mut dicts = Vec::new();
        for entry in fs::read_dir(self.dicts_dir()).map_err(|e| e.to_string())? {
            let path = entry.map_err(|e| e.to_string())?.path();
            if path.extension().and_then(|s| s.to_str()) == Some("json") {
                if let Some(dict) = self.read_json_opt::<DictionaryFile>(&path)? {
                    dicts.push(dict);
                }
            }
        }
        dicts.sort_by(|a, b| a.language.cmp(&b.language));
        Ok(dicts)
    }

    pub fn get_dictionary(&self, language: &str) -> Result<Option<DictionaryFile>, String> {
        let lang = normalize_language_code(language);
        let path = self
            .dicts_dir()
            .join(format!("{}.json", Self::safe_file_stem(&lang)));
        self.read_json_opt(&path)
    }

    pub fn put_dictionary(&self, file: &DictionaryFile, mark_dirty: bool) -> Result<(), String> {
        let lang = normalize_language_code(&file.language);
        let mut normalized = file.clone();
        normalized.language = lang.clone();
        let path = self
            .dicts_dir()
            .join(format!("{}.json", Self::safe_file_stem(&lang)));
        self.write_json(&path, &normalized, false)?;
        if mark_dirty {
            let mut meta = self.load_sync_meta()?;
            let prev = meta.dictionaries.get(&lang).cloned();
            meta.dictionaries.insert(
                lang.clone(),
                DictionarySyncRecord {
                    language: lang,
                    etag: prev.as_ref().and_then(|r| r.etag.clone()),
                    dirty: true,
                    last_synced_at: prev.and_then(|r| r.last_synced_at),
                },
            );
            self.save_sync_meta(&meta)?;
        }
        Ok(())
    }

    // --- Notes ---
    pub fn list_notes(&self, include_deleted: bool) -> Result<Vec<NoteItem>, String> {
        let mut notes = Vec::new();
        for entry in fs::read_dir(self.notes_dir()).map_err(|e| e.to_string())? {
            let path = entry.map_err(|e| e.to_string())?.path();
            if path.extension().and_then(|s| s.to_str()) == Some("json") {
                if let Some(note) = self.read_json_opt::<NoteItem>(&path)? {
                    if include_deleted || note.deleted_at.is_none() {
                        notes.push(note);
                    }
                }
            }
        }
        notes.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        Ok(notes)
    }

    pub fn get_note(&self, id: &str) -> Result<Option<NoteItem>, String> {
        let path = self
            .notes_dir()
            .join(format!("{}.json", Self::safe_file_stem(id)));
        self.read_json_opt(&path)
    }

    pub fn put_note(&self, note: &NoteItem, mark_dirty: bool) -> Result<(), String> {
        let path = self
            .notes_dir()
            .join(format!("{}.json", Self::safe_file_stem(&note.id)));
        self.write_json(&path, note, false)?;
        if mark_dirty {
            let mut meta = self.load_sync_meta()?;
            let prev = meta.notes.get(&note.id).cloned();
            meta.notes.insert(
                note.id.clone(),
                NoteSyncRecord {
                    id: note.id.clone(),
                    etag: prev.as_ref().and_then(|r| r.etag.clone()),
                    dirty: true,
                    last_synced_at: prev.and_then(|r| r.last_synced_at),
                },
            );
            self.save_sync_meta(&meta)?;
        }
        Ok(())
    }

    pub fn delete_note(&self, id: &str, now_override: Option<&str>) -> Result<(), String> {
        let Some(mut note) = self.get_note(id)? else {
            return Ok(());
        };
        let now = now_override.map(|s| s.to_string()).unwrap_or_else(now_iso_utc);
        note.updated_at = now.clone();
        note.deleted_at = Some(now);
        self.put_note(&note, true)
    }

    // --- Strictly Local-Only Conflicts ---
    fn conflicts_path(&self) -> PathBuf {
        self.local_dir().join("conflicts.json")
    }

    pub fn list_conflicts(&self) -> Result<Vec<LocalConflict>, String> {
        Ok(self.read_json_opt(&self.conflicts_path())?.unwrap_or_default())
    }

    pub fn add_conflicts(&self, new_conflicts: &[LocalConflict]) -> Result<(), String> {
        if new_conflicts.is_empty() {
            return Ok(());
        }
        let mut all = self.list_conflicts()?;
        all.extend_from_slice(new_conflicts);
        self.replace_conflicts(&all)
    }

    pub fn replace_conflicts(&self, conflicts: &[LocalConflict]) -> Result<(), String> {
        self.write_json(&self.conflicts_path(), &conflicts.to_vec(), false)
    }

    // --- Sync Metadata (local-only) ---
    fn sync_meta_path(&self) -> PathBuf {
        self.local_dir().join("sync_meta.json")
    }

    fn load_sync_meta(&self) -> Result<SyncMetaStore, String> {
        Ok(self.read_json_opt(&self.sync_meta_path())?.unwrap_or_default())
    }

    fn save_sync_meta(&self, meta: &SyncMetaStore) -> Result<(), String> {
        self.write_json(&self.sync_meta_path(), meta, false)
    }

    pub fn get_text_sync_record(&self, id: &str) -> Result<Option<TextSyncRecord>, String> {
        Ok(self.load_sync_meta()?.texts.get(id).cloned())
    }

    pub fn list_text_sync_records(&self) -> Result<Vec<TextSyncRecord>, String> {
        Ok(self.load_sync_meta()?.texts.into_values().collect())
    }

    pub fn put_text_sync_record(&self, record: &TextSyncRecord) -> Result<(), String> {
        let mut meta = self.load_sync_meta()?;
        meta.texts.insert(record.id.clone(), record.clone());
        self.save_sync_meta(&meta)
    }

    pub fn get_dict_sync_record(
        &self,
        language: &str,
    ) -> Result<Option<DictionarySyncRecord>, String> {
        let lang = normalize_language_code(language);
        Ok(self.load_sync_meta()?.dictionaries.get(&lang).cloned())
    }

    pub fn list_dict_sync_records(&self) -> Result<Vec<DictionarySyncRecord>, String> {
        Ok(self.load_sync_meta()?.dictionaries.into_values().collect())
    }

    pub fn put_dict_sync_record(&self, record: &DictionarySyncRecord) -> Result<(), String> {
        let mut meta = self.load_sync_meta()?;
        let lang = normalize_language_code(&record.language);
        let mut normalized = record.clone();
        normalized.language = lang.clone();
        meta.dictionaries.insert(lang, normalized);
        self.save_sync_meta(&meta)
    }

    pub fn get_note_sync_record(&self, id: &str) -> Result<Option<NoteSyncRecord>, String> {
        Ok(self.load_sync_meta()?.notes.get(id).cloned())
    }

    pub fn list_note_sync_records(&self) -> Result<Vec<NoteSyncRecord>, String> {
        Ok(self.load_sync_meta()?.notes.into_values().collect())
    }

    pub fn put_note_sync_record(&self, record: &NoteSyncRecord) -> Result<(), String> {
        let mut meta = self.load_sync_meta()?;
        meta.notes.insert(record.id.clone(), record.clone());
        self.save_sync_meta(&meta)
    }

    // --- StarDict local cache ---
    pub fn list_stardict_packs(&self) -> Result<Vec<StarDictCachePackWire>, String> {
        let mut packs = Vec::new();
        for entry in fs::read_dir(self.stardict_dir()).map_err(|e| e.to_string())? {
            let path = entry.map_err(|e| e.to_string())?.path();
            if path.extension().and_then(|s| s.to_str()) == Some("json") {
                if let Some(pack) = self.read_json_opt::<StarDictCachePackWire>(&path)? {
                    packs.push(pack);
                }
            }
        }
        packs.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(packs)
    }

    pub fn list_stardict_pack_meta(&self) -> Result<Vec<StarDictCachePackMeta>, String> {
        Ok(self
            .list_stardict_packs()?
            .into_iter()
            .map(|p| StarDictCachePackMeta {
                name: p.name,
                language: p.language,
                bookname: p.bookname,
                is_dict_dz: p.is_dict_dz,
                is_idx_gz: p.is_idx_gz,
                cached_at: p.cached_at,
                byte_size: p.byte_size,
            })
            .collect())
    }

    pub fn get_stardict_pack(&self, name: &str) -> Result<Option<StarDictCachePackWire>, String> {
        let path = self
            .stardict_dir()
            .join(format!("{}.json", Self::safe_file_stem(name)));
        self.read_json_opt(&path)
    }

    pub fn put_stardict_pack(&self, pack: &StarDictCachePackWire) -> Result<(), String> {
        let path = self
            .stardict_dir()
            .join(format!("{}.json", Self::safe_file_stem(&pack.name)));
        self.write_json(&path, pack, false)
    }

    pub fn delete_stardict_pack(&self, name: &str) -> Result<(), String> {
        let path = self
            .stardict_dir()
            .join(format!("{}.json", Self::safe_file_stem(name)));
        if path.exists() {
            fs::remove_file(&path).map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    // --- Settings & Credentials (strictly local-only) ---
    fn settings_path(&self) -> PathBuf {
        self.local_dir().join("settings.json")
    }

    fn credentials_path(&self) -> PathBuf {
        self.local_dir().join("credentials.json")
    }

    pub fn get_settings(&self) -> Result<AppSettings, String> {
        Ok(self.read_json_opt(&self.settings_path())?.unwrap_or_default())
    }

    pub fn put_settings(&self, settings: &AppSettings) -> Result<(), String> {
        self.write_json(&self.settings_path(), settings, false)
    }

    pub fn get_webdav_password(&self) -> Result<String, String> {
        let store: CredentialsStore = self
            .read_json_opt(&self.credentials_path())?
            .unwrap_or_default();
        Ok(store.webdav_password)
    }

    pub fn set_webdav_password(&self, password: &str) -> Result<(), String> {
        let mut store: CredentialsStore = self
            .read_json_opt(&self.credentials_path())?
            .unwrap_or_default();
        store.webdav_password = password.to_string();
        self.write_json(&self.credentials_path(), &store, true)
    }

    pub fn get_github_token(&self) -> Result<String, String> {
        let store: CredentialsStore = self
            .read_json_opt(&self.credentials_path())?
            .unwrap_or_default();
        Ok(store.github_token)
    }

    pub fn set_github_token(&self, token: &str) -> Result<(), String> {
        let mut store: CredentialsStore = self
            .read_json_opt(&self.credentials_path())?
            .unwrap_or_default();
        store.github_token = token.trim().to_string();
        self.write_json(&self.credentials_path(), &store, true)
    }

    pub fn decode_pack_bytes(pack: &StarDictCachePackWire) -> Result<(Vec<u8>, Vec<u8>), String> {
        let idx = BASE64
            .decode(&pack.idx_base64)
            .map_err(|e| format!("Invalid idx base64: {e}"))?;
        let dict = BASE64
            .decode(&pack.dict_base64)
            .map_err(|e| format!("Invalid dict base64: {e}"))?;
        Ok((idx, dict))
    }
}
