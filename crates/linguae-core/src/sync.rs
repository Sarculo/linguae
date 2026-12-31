use crate::merge::merge_dictionary_files;
use crate::models::{
    now_iso_utc, DictionaryFile, DictionarySyncRecord, NoteItem, NoteSyncRecord, SyncMeta,
    TextDocument, TextSyncRecord,
};
use crate::normalize::normalize_language_code;
use crate::storage::LocalFileStorage;
use regex::Regex;
use reqwest::blocking::Client;
use reqwest::Method;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;
use uuid::Uuid;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteEntry {
    pub href: String,
    pub name: String,
    pub is_collection: bool,
    pub etag: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    pub texts_pulled: usize,
    pub texts_pushed: usize,
    pub text_conflict_copies: usize,
    pub dictionaries_pulled: usize,
    pub dictionaries_pushed: usize,
    pub dictionaries_merged: usize,
    pub notes_pulled: usize,
    pub notes_pushed: usize,
    pub note_conflict_copies: usize,
    pub errors: Vec<String>,
    pub synced_at: String,
}

fn decode_xml_entities(input: &str) -> String {
    input
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

fn extract_tag_text(xml: &str, local_name: &str) -> Option<String> {
    let pattern = format!(
        r"(?is)<(?:[A-Za-z0-9_-]+:)?{local_name}(?:\s[^>]*)?>(.*?)</(?:[A-Za-z0-9_-]+:)?{local_name}>"
    );
    let re = Regex::new(&pattern).ok()?;
    let caps = re.captures(xml)?;
    let val = decode_xml_entities(caps.get(1)?.as_str().trim());
    if val.is_empty() {
        None
    } else {
        Some(val)
    }
}

fn response_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?is)<(?:[A-Za-z0-9_-]+:)?response(?:\s[^>]*)?>(.*?)</(?:[A-Za-z0-9_-]+:)?response>")
            .expect("valid response regex")
    })
}

fn collection_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)<(?:[A-Za-z0-9_-]+:)?collection(?:\s[^>]*)?/?>")
            .expect("valid collection regex")
    })
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h1), Some(h2)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((h1 << 4) | h2);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn name_from_href(href: &str) -> String {
    let path = if href.starts_with("http://") || href.starts_with("https://") {
        url::Url::parse(href)
            .map(|u| u.path().to_string())
            .unwrap_or_else(|_| href.to_string())
    } else {
        href.to_string()
    };
    let trimmed = path.trim_end_matches('/');
    let raw = match trimmed.rfind('/') {
        Some(idx) => &trimmed[idx + 1..],
        None => trimmed,
    };
    percent_decode(raw)
}

/// Namespace-agnostic WebDAV XML multistatus parser.
pub fn parse_multistatus_xml(xml: &str) -> Vec<RemoteEntry> {
    let mut entries = Vec::new();
    for caps in response_regex().captures_iter(xml) {
        let block = caps.get(1).map(|m| m.as_str()).unwrap_or("");
        if let Some(href) = extract_tag_text(block, "href") {
            let etag = extract_tag_text(block, "getetag");
            let is_collection = collection_regex().is_match(block) || href.ends_with('/');
            entries.push(RemoteEntry {
                name: name_from_href(&href),
                href,
                is_collection,
                etag,
            });
        }
    }
    entries
}

fn normalize_prefix(path: &str, fallback: &str) -> String {
    let raw = if path.trim().is_empty() {
        fallback
    } else {
        path.trim()
    };
    let with_lead = if raw.starts_with('/') {
        raw.to_string()
    } else {
        format!("/{raw}")
    };
    let mut clean = with_lead.replace("//", "/");
    while clean.contains("//") {
        clean = clean.replace("//", "/");
    }
    clean.trim_end_matches('/').to_string()
}

fn assert_schema_v1(val: &serde_json::Value, label: &str) -> Result<(), String> {
    let Some(v) = val.get("schemaVersion").and_then(|v| v.as_u64()) else {
        return Err(format!("Missing schemaVersion in {label}."));
    };
    if v > 1 {
        return Err(format!(
            "Unsupported schemaVersion {v} in {label}. Upgrade Linguae before syncing."
        ));
    }
    if v != 1 {
        return Err(format!("Invalid schemaVersion {v} in {label}."));
    }
    Ok(())
}

#[derive(Clone)]
pub struct WebDavClient {
    client: Client,
    base_url: String,
    root_prefix: String,
    stardict_prefix: String,
    username: String,
    password: String,
}

impl WebDavClient {
    pub fn new(
        base_url: &str,
        root_path: &str,
        stardict_folder: &str,
        username: &str,
        password: &str,
    ) -> Result<Self, String> {
        let base = base_url.trim().trim_end_matches('/').to_string();
        if base.is_empty() {
            return Err("WebDAV server URL is required.".to_string());
        }
        let client = Client::builder()
            .build()
            .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;
        let root_prefix = normalize_prefix(root_path, "/linguae");
        let default_sd = format!("{root_prefix}/stardict");
        let stardict_prefix = normalize_prefix(stardict_folder, &default_sd);
        Ok(Self {
            client,
            base_url: base,
            root_prefix,
            stardict_prefix,
            username: username.to_string(),
            password: password.to_string(),
        })
    }

    fn url(&self, path: &str) -> String {
        let p = if path.starts_with('/') {
            path.to_string()
        } else {
            format!("/{path}")
        };
        format!("{}{p}", self.base_url)
    }

    fn auth(&self, rb: reqwest::blocking::RequestBuilder) -> reqwest::blocking::RequestBuilder {
        if !self.username.is_empty() || !self.password.is_empty() {
            rb.basic_auth(&self.username, Some(&self.password))
        } else {
            rb
        }
    }

    fn mkcol(&self, path: &str) -> Result<(), String> {
        let method = Method::from_bytes(b"MKCOL").map_err(|e| e.to_string())?;
        let res = self
            .auth(self.client.request(method, self.url(&format!("{path}/"))))
            .send()
            .map_err(|e| e.to_string())?;
        let code = res.status().as_u16();
        if matches!(code, 200 | 201 | 204 | 405) {
            return Ok(());
        }
        Err(format!("MKCOL {path} failed with HTTP {code}"))
    }

    fn propfind(&self, path: &str) -> Result<Vec<RemoteEntry>, String> {
        let method = Method::from_bytes(b"PROPFIND").map_err(|e| e.to_string())?;
        let target_url = self.url(&format!("{path}/"));
        let res = self
            .auth(
                self.client
                    .request(method, &target_url)
                    .header("Depth", "1")
                    .header("Content-Type", "application/xml; charset=utf-8"),
            )
            .send()
            .map_err(|e| e.to_string())?;
        let code = res.status().as_u16();
        if code == 404 {
            return Ok(Vec::new());
        }
        if code != 207 && !res.status().is_success() {
            return Err(format!("PROPFIND {path} failed with HTTP {code}"));
        }
        let xml = res.text().map_err(|e| e.to_string())?;
        let target_path = url::Url::parse(&target_url)
            .map(|u| u.path().trim_end_matches('/').to_string())
            .unwrap_or_else(|_| path.trim_end_matches('/').to_string());
        Ok(parse_multistatus_xml(&xml)
            .into_iter()
            .filter(|e| {
                let ep = if e.href.starts_with("http") {
                    url::Url::parse(&e.href)
                        .map(|u| u.path().trim_end_matches('/').to_string())
                        .unwrap_or_else(|_| e.href.trim_end_matches('/').to_string())
                } else {
                    e.href.trim_end_matches('/').to_string()
                };
                percent_decode(&ep) != percent_decode(&target_path)
            })
            .collect())
    }

    pub fn test_connection(&self) -> Result<String, String> {
        let method = Method::from_bytes(b"PROPFIND").map_err(|e| e.to_string())?;
        let res = self
            .auth(
                self.client
                    .request(method, self.url(&format!("{}/", self.root_prefix)))
                    .header("Depth", "0"),
            )
            .send()
            .map_err(|e| e.to_string())?;
        let code = res.status().as_u16();
        if code == 207 || res.status().is_success() {
            Ok("Connected to WebDAV folder.".to_string())
        } else if code == 404 {
            Ok("Server reachable. Root folder will be created on first sync.".to_string())
        } else {
            Err(format!("WebDAV returned HTTP {code}."))
        }
    }

    pub fn ensure_layout(&self) -> Result<(), String> {
        self.mkcol(&self.root_prefix)?;
        self.mkcol(&format!("{}/texts", self.root_prefix))?;
        self.mkcol(&format!("{}/dictionaries", self.root_prefix))?;
        self.mkcol(&format!("{}/notes", self.root_prefix))?;
        Ok(())
    }

    pub fn get_json_opt<T: serde::de::DeserializeOwned>(
        &self,
        path: &str,
        label: &str,
    ) -> Result<Option<(T, Option<String>)>, String> {
        let res = self
            .auth(self.client.get(self.url(path)))
            .send()
            .map_err(|e| e.to_string())?;
        if res.status().as_u16() == 404 {
            return Ok(None);
        }
        if !res.status().is_success() {
            return Err(format!("GET {path} failed with HTTP {}", res.status().as_u16()));
        }
        let etag = res
            .headers()
            .get("etag")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string());
        let val: serde_json::Value = res.json().map_err(|e| format!("Invalid JSON in {label}: {e}"))?;
        assert_schema_v1(&val, label)?;
        let data: T = serde_json::from_value(val).map_err(|e| format!("Schema error in {label}: {e}"))?;
        Ok(Some((data, etag)))
    }

    pub fn put_json<T: Serialize>(
        &self,
        path: &str,
        value: &T,
        if_match: Option<&str>,
    ) -> Result<Option<String>, String> {
        let body = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
        let mut rb = self
            .auth(self.client.put(self.url(path)))
            .header("Content-Type", "application/json; charset=utf-8")
            .body(body);
        if let Some(tag) = if_match {
            rb = rb.header("If-Match", tag);
        }
        let res = rb.send().map_err(|e| e.to_string())?;
        if res.status().as_u16() == 412 {
            return Err("PRECONDITION_FAILED".to_string());
        }
        if !res.status().is_success() {
            return Err(format!("PUT {path} failed with HTTP {}", res.status().as_u16()));
        }
        Ok(res
            .headers()
            .get("etag")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string()))
    }

    pub fn list_texts(&self) -> Result<Vec<RemoteEntry>, String> {
        Ok(self
            .propfind(&format!("{}/texts", self.root_prefix))?
            .into_iter()
            .filter(|e| !e.is_collection && e.name.ends_with(".json"))
            .collect())
    }

    pub fn list_dictionaries(&self) -> Result<Vec<RemoteEntry>, String> {
        Ok(self
            .propfind(&format!("{}/dictionaries", self.root_prefix))?
            .into_iter()
            .filter(|e| !e.is_collection && e.name.ends_with(".json"))
            .collect())
    }

    pub fn list_notes(&self) -> Result<Vec<RemoteEntry>, String> {
        Ok(self
            .propfind(&format!("{}/notes", self.root_prefix))?
            .into_iter()
            .filter(|e| !e.is_collection && e.name.ends_with(".json"))
            .collect())
    }

    pub fn list_stardict_pack_names(&self) -> Result<Vec<String>, String> {
        let mut names: Vec<String> = self
            .propfind(&self.stardict_prefix)?
            .into_iter()
            .filter(|e| e.is_collection && !e.name.is_empty())
            .map(|e| e.name)
            .collect();
        names.sort();
        Ok(names)
    }

    pub fn list_stardict_pack_files(&self, pack_name: &str) -> Result<Vec<RemoteEntry>, String> {
        Ok(self
            .propfind(&format!("{}/{pack_name}", self.stardict_prefix))?
            .into_iter()
            .filter(|e| !e.is_collection && !e.name.is_empty())
            .collect())
    }

    pub fn download_stardict_file(&self, pack_name: &str, file_name: &str) -> Result<Vec<u8>, String> {
        let path = format!("{}/{pack_name}/{file_name}", self.stardict_prefix);
        let res = self
            .auth(self.client.get(self.url(&path)))
            .send()
            .map_err(|e| e.to_string())?;
        if !res.status().is_success() {
            return Err(format!(
                "Download {file_name} failed with HTTP {}",
                res.status().as_u16()
            ));
        }
        Ok(res.bytes().map_err(|e| e.to_string())?.to_vec())
    }
}

/// Synchronize texts and dictionaries with WebDAV.
/// STRICTLY NEVER reads or uploads `local/conflicts.json`, `local/credentials.json`,
/// or `local/stardict/`.
pub fn run_sync(storage: &LocalFileStorage, client: &WebDavClient) -> Result<SyncReport, String> {
    let now = now_iso_utc();
    let mut report = SyncReport {
        synced_at: now.clone(),
        ..Default::default()
    };

    client.ensure_layout()?;
    let meta_path = format!("{}/meta.json", client.root_prefix);
    if client.get_json_opt::<SyncMeta>(&meta_path, "meta.json")?.is_none() {
        client.put_json(
            &meta_path,
            &SyncMeta {
                schema_version: 1,
                app: "linguae".to_string(),
                created_at: now.clone(),
                updated_at: now.clone(),
            },
            None,
        )?;
    }

    // --- Texts ---
    let remote_texts: HashMap<String, RemoteEntry> = client
        .list_texts()?
        .into_iter()
        .map(|e| {
            let id = e.name.trim_end_matches(".json").to_string();
            (id, e)
        })
        .collect();
    let local_texts: HashMap<String, TextDocument> = storage
        .list_texts(true)?
        .into_iter()
        .map(|d| (d.id.clone(), d))
        .collect();
    let mut all_ids: HashSet<String> = HashSet::new();
    all_ids.extend(remote_texts.keys().cloned());
    all_ids.extend(local_texts.keys().cloned());

    for id in all_ids {
        let remote_entry = remote_texts.get(&id);
        let local_doc = local_texts.get(&id);
        let sync_rec = storage.get_text_sync_record(&id)?;
        let rpath = format!("{}/texts/{id}.json", client.root_prefix);

        let res: Result<(), String> = (|| match (remote_entry, local_doc) {
            (Some(re), None) => {
                if let Some((doc, etag)) =
                    client.get_json_opt::<TextDocument>(&rpath, &format!("texts/{id}.json"))?
                {
                    storage.put_text(&doc, false)?;
                    storage.put_text_sync_record(&TextSyncRecord {
                        id: id.clone(),
                        etag: etag.or_else(|| re.etag.clone()),
                        dirty: false,
                        last_synced_at: Some(now.clone()),
                    })?;
                    report.texts_pulled += 1;
                }
                Ok(())
            }
            (None, Some(ld)) => {
                let etag = client.put_json(&rpath, ld, None)?;
                storage.put_text_sync_record(&TextSyncRecord {
                    id: id.clone(),
                    etag,
                    dirty: false,
                    last_synced_at: Some(now.clone()),
                })?;
                report.texts_pushed += 1;
                Ok(())
            }
            (Some(re), Some(ld)) => {
                let dirty = sync_rec.as_ref().map(|r| r.dirty).unwrap_or(false);
                let remote_changed = match (&re.etag, sync_rec.as_ref().and_then(|r| r.etag.as_ref()))
                {
                    (Some(a), Some(b)) => a != b,
                    _ => false,
                };
                if !dirty && (remote_changed || sync_rec.as_ref().and_then(|r| r.etag.as_ref()).is_none()) {
                    if let Some((doc, etag)) =
                        client.get_json_opt::<TextDocument>(&rpath, &format!("texts/{id}.json"))?
                    {
                        if doc.updated_at != ld.updated_at {
                            storage.put_text(&doc, false)?;
                            report.texts_pulled += 1;
                        }
                        storage.put_text_sync_record(&TextSyncRecord {
                            id: id.clone(),
                            etag: etag.or_else(|| re.etag.clone()),
                            dirty: false,
                            last_synced_at: Some(now.clone()),
                        })?;
                    }
                    return Ok(());
                }
                if dirty && !remote_changed {
                    match client.put_json(&rpath, ld, sync_rec.as_ref().and_then(|r| r.etag.as_deref())) {
                        Ok(etag) => {
                            storage.put_text_sync_record(&TextSyncRecord {
                                id: id.clone(),
                                etag: etag.or_else(|| re.etag.clone()),
                                dirty: false,
                                last_synced_at: Some(now.clone()),
                            })?;
                            report.texts_pushed += 1;
                            return Ok(());
                        }
                        Err(err) if err == "PRECONDITION_FAILED" => {}
                        Err(err) => return Err(err),
                    }
                }
                // Concurrent edit -> preserve remote + conflict copy
                if let Some((remote_doc, etag)) =
                    client.get_json_opt::<TextDocument>(&rpath, &format!("texts/{id}.json"))?
                {
                    if remote_doc == *ld {
                        storage.put_text_sync_record(&TextSyncRecord {
                            id: id.clone(),
                            etag: etag.or_else(|| re.etag.clone()),
                            dirty: false,
                            last_synced_at: Some(now.clone()),
                        })?;
                        return Ok(());
                    }
                    let copy_id = Uuid::new_v4().to_string();
                    let mut copy = ld.clone();
                    copy.id = copy_id.clone();
                    copy.title = format!("{} (conflict copy)", ld.title);
                    copy.updated_at = now.clone();
                    copy.deleted_at = None;
                    storage.put_text(&remote_doc, false)?;
                    storage.put_text_sync_record(&TextSyncRecord {
                        id: id.clone(),
                        etag: etag.or_else(|| re.etag.clone()),
                        dirty: false,
                        last_synced_at: Some(now.clone()),
                    })?;
                    let copy_path = format!("{}/texts/{copy_id}.json", client.root_prefix);
                    let copy_etag = client.put_json(&copy_path, &copy, None)?;
                    storage.put_text(&copy, false)?;
                    storage.put_text_sync_record(&TextSyncRecord {
                        id: copy_id,
                        etag: copy_etag,
                        dirty: false,
                        last_synced_at: Some(now.clone()),
                    })?;
                    report.texts_pulled += 1;
                    report.text_conflict_copies += 1;
                    report.texts_pushed += 1;
                }
                Ok(())
            }
            (None, None) => Ok(()),
        })();

        if let Err(err) = res {
            report.errors.push(format!("Text \"{id}\": {err}"));
        }
    }

    // --- Dictionaries ---
    let remote_dicts: HashMap<String, RemoteEntry> = client
        .list_dictionaries()?
        .into_iter()
        .map(|e| {
            let lang = normalize_language_code(e.name.trim_end_matches(".json"));
            (lang, e)
        })
        .collect();
    let local_dicts: HashMap<String, DictionaryFile> = storage
        .list_dictionaries()?
        .into_iter()
        .map(|d| (normalize_language_code(&d.language), d))
        .collect();
    let mut all_langs: HashSet<String> = HashSet::new();
    all_langs.extend(remote_dicts.keys().cloned());
    all_langs.extend(local_dicts.keys().cloned());

    for lang in all_langs {
        let remote_entry = remote_dicts.get(&lang);
        let local_dict = local_dicts.get(&lang);
        let sync_rec = storage.get_dict_sync_record(&lang)?;
        let rpath = format!("{}/dictionaries/{lang}.json", client.root_prefix);

        let res: Result<(), String> = (|| match (remote_entry, local_dict) {
            (Some(re), None) => {
                if let Some((dict, etag)) =
                    client.get_json_opt::<DictionaryFile>(&rpath, &format!("dictionaries/{lang}.json"))?
                {
                    storage.put_dictionary(&dict, false)?;
                    storage.put_dict_sync_record(&DictionarySyncRecord {
                        language: lang.clone(),
                        etag: etag.or_else(|| re.etag.clone()),
                        dirty: false,
                        last_synced_at: Some(now.clone()),
                    })?;
                    report.dictionaries_pulled += 1;
                }
                Ok(())
            }
            (None, Some(ld)) => {
                let etag = client.put_json(&rpath, ld, None)?;
                storage.put_dict_sync_record(&DictionarySyncRecord {
                    language: lang.clone(),
                    etag,
                    dirty: false,
                    last_synced_at: Some(now.clone()),
                })?;
                report.dictionaries_pushed += 1;
                Ok(())
            }
            (Some(re), Some(ld)) => {
                let dirty = sync_rec.as_ref().map(|r| r.dirty).unwrap_or(false);
                let remote_changed = match (&re.etag, sync_rec.as_ref().and_then(|r| r.etag.as_ref()))
                {
                    (Some(a), Some(b)) => a != b,
                    _ => false,
                };
                if !dirty && !remote_changed && sync_rec.as_ref().and_then(|r| r.etag.as_ref()).is_some() {
                    return Ok(());
                }
                let Some((remote_dict, etag)) =
                    client.get_json_opt::<DictionaryFile>(&rpath, &format!("dictionaries/{lang}.json"))?
                else {
                    let new_etag = client.put_json(&rpath, ld, None)?;
                    storage.put_dict_sync_record(&DictionarySyncRecord {
                        language: lang.clone(),
                        etag: new_etag,
                        dirty: false,
                        last_synced_at: Some(now.clone()),
                    })?;
                    report.dictionaries_pushed += 1;
                    return Ok(());
                };
                let merged = merge_dictionary_files(ld, &remote_dict)?;
                let local_diff = merged != *ld;
                let remote_diff = merged != remote_dict;
                if local_diff {
                    storage.put_dictionary(&merged, false)?;
                    report.dictionaries_merged += 1;
                }
                if remote_diff {
                    let new_etag = client.put_json(&rpath, &merged, etag.as_deref().or(re.etag.as_deref()))?;
                    storage.put_dict_sync_record(&DictionarySyncRecord {
                        language: lang.clone(),
                        etag: new_etag.or(etag).or_else(|| re.etag.clone()),
                        dirty: false,
                        last_synced_at: Some(now.clone()),
                    })?;
                    report.dictionaries_pushed += 1;
                } else {
                    storage.put_dict_sync_record(&DictionarySyncRecord {
                        language: lang.clone(),
                        etag: etag.or_else(|| re.etag.clone()),
                        dirty: false,
                        last_synced_at: Some(now.clone()),
                    })?;
                    if local_diff {
                        report.dictionaries_pulled += 1;
                    }
                }
                Ok(())
            }
            (None, None) => Ok(()),
        })();

        if let Err(err) = res {
            report.errors.push(format!("Dictionary \"{lang}\": {err}"));
        }
    }

    // --- Notes ---
    let remote_notes: HashMap<String, RemoteEntry> = client
        .list_notes()?
        .into_iter()
        .map(|e| {
            let id = e.name.trim_end_matches(".json").to_string();
            (id, e)
        })
        .collect();
    let local_notes: HashMap<String, NoteItem> = storage
        .list_notes(true)?
        .into_iter()
        .map(|n| (n.id.clone(), n))
        .collect();
    let mut all_note_ids: HashSet<String> = HashSet::new();
    all_note_ids.extend(remote_notes.keys().cloned());
    all_note_ids.extend(local_notes.keys().cloned());

    for id in all_note_ids {
        let remote_entry = remote_notes.get(&id);
        let local_note = local_notes.get(&id);
        let sync_rec = storage.get_note_sync_record(&id)?;
        let rpath = format!("{}/notes/{id}.json", client.root_prefix);

        let res: Result<(), String> = (|| match (remote_entry, local_note) {
            (Some(re), None) => {
                if let Some((note, etag)) =
                    client.get_json_opt::<NoteItem>(&rpath, &format!("notes/{id}.json"))?
                {
                    storage.put_note(&note, false)?;
                    storage.put_note_sync_record(&NoteSyncRecord {
                        id: id.clone(),
                        etag: etag.or_else(|| re.etag.clone()),
                        dirty: false,
                        last_synced_at: Some(now.clone()),
                    })?;
                    report.notes_pulled += 1;
                }
                Ok(())
            }
            (None, Some(ln)) => {
                let etag = client.put_json(&rpath, ln, None)?;
                storage.put_note_sync_record(&NoteSyncRecord {
                    id: id.clone(),
                    etag,
                    dirty: false,
                    last_synced_at: Some(now.clone()),
                })?;
                report.notes_pushed += 1;
                Ok(())
            }
            (Some(re), Some(ln)) => {
                let dirty = sync_rec.as_ref().map(|r| r.dirty).unwrap_or(false);
                let remote_changed = match (&re.etag, sync_rec.as_ref().and_then(|r| r.etag.as_ref()))
                {
                    (Some(a), Some(b)) => a != b,
                    _ => false,
                };
                if !dirty && !remote_changed && sync_rec.as_ref().and_then(|r| r.etag.as_ref()).is_some() {
                    return Ok(());
                }
                if dirty && !remote_changed {
                    match client.put_json(&rpath, ln, sync_rec.as_ref().and_then(|r| r.etag.as_deref())) {
                        Ok(new_etag) => {
                            storage.put_note_sync_record(&NoteSyncRecord {
                                id: id.clone(),
                                etag: new_etag.or_else(|| re.etag.clone()),
                                dirty: false,
                                last_synced_at: Some(now.clone()),
                            })?;
                            report.notes_pushed += 1;
                            return Ok(());
                        }
                        Err(err) if err == "PRECONDITION_FAILED" => {}
                        Err(err) => return Err(err),
                    }
                }
                let Some((remote_note, etag)) =
                    client.get_json_opt::<NoteItem>(&rpath, &format!("notes/{id}.json"))?
                else {
                    return Ok(());
                };
                if remote_note == *ln {
                    storage.put_note_sync_record(&NoteSyncRecord {
                        id: id.clone(),
                        etag: etag.or_else(|| re.etag.clone()),
                        dirty: false,
                        last_synced_at: Some(now.clone()),
                    })?;
                    return Ok(());
                }
                let copy_id = Uuid::new_v4().to_string();
                let mut copy = ln.clone();
                copy.id = copy_id.clone();
                copy.header = format!("{} (conflict copy)", ln.header);
                copy.updated_at = now.clone();
                copy.deleted_at = None;

                storage.put_note(&remote_note, false)?;
                storage.put_note_sync_record(&NoteSyncRecord {
                    id: id.clone(),
                    etag: etag.or_else(|| re.etag.clone()),
                    dirty: false,
                    last_synced_at: Some(now.clone()),
                })?;
                let copy_path = format!("{}/notes/{copy_id}.json", client.root_prefix);
                let copy_etag = client.put_json(&copy_path, &copy, None)?;
                storage.put_note(&copy, false)?;
                storage.put_note_sync_record(&NoteSyncRecord {
                    id: copy_id,
                    etag: copy_etag,
                    dirty: false,
                    last_synced_at: Some(now.clone()),
                })?;
                report.notes_pulled += 1;
                report.note_conflict_copies += 1;
                report.notes_pushed += 1;
                Ok(())
            }
            (None, None) => Ok(()),
        })();

        if let Err(err) = res {
            report.errors.push(format!("Note \"{id}\": {err}"));
        }
    }

    let mut settings = storage.get_settings()?;
    settings.last_synced_at = Some(now);
    storage.put_settings(&settings)?;

    Ok(report)
}
