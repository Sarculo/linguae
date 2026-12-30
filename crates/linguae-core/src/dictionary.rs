use crate::models::{DictionaryLookupResult, StarDictCachePackWire};
use crate::normalize::normalize_language_code;
use crate::storage::LocalFileStorage;
use flate2::read::GzDecoder;
use regex::Regex;
use reqwest::blocking::Client;
use serde::Deserialize;
use std::collections::HashMap;
use std::io::Read;
use std::sync::OnceLock;

fn tag_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"<[^>]+>").expect("valid html tag regex"))
}

fn strip_html(input: &str) -> String {
    let br = input
        .replace("<br>", "\n")
        .replace("<br/>", "\n")
        .replace("<br />", "\n")
        .replace("</p>", "\n");
    let stripped = tag_regex().replace_all(&br, "");
    stripped
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

#[derive(Deserialize)]
struct WiktDef {
    definition: Option<String>,
    examples: Option<Vec<String>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WiktSection {
    part_of_speech: Option<String>,
    definitions: Option<Vec<WiktDef>>,
}

pub fn lookup_wiktionary(
    term: &str,
    language: &str,
    max_results: usize,
) -> Result<Vec<DictionaryLookupResult>, String> {
    let trimmed = term.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let client = Client::builder()
        .user_agent("linguae/1.0 (personal language notebook)")
        .build()
        .map_err(|e| e.to_string())?;
    let lang_key = normalize_language_code(language);
    let base_lang = lang_key.split('-').next().unwrap_or(&lang_key);

    let fetch = |word: &str| -> Result<Option<HashMap<String, Vec<WiktSection>>>, String> {
        let encoded: String = url::form_urlencoded::byte_serialize(word.as_bytes()).collect();
        let endpoint = format!("https://en.wiktionary.org/api/rest_v1/page/definition/{encoded}");
        let res = client
            .get(endpoint)
            .header("Accept", "application/json")
            .send()
            .map_err(|e| e.to_string())?;
        if res.status().as_u16() == 404 {
            return Ok(None);
        }
        if !res.status().is_success() {
            return Err(format!("Wiktionary returned HTTP {}.", res.status().as_u16()));
        }
        let parsed = res.json().map_err(|e| e.to_string())?;
        Ok(Some(parsed))
    };

    let mut headword = trimmed.to_string();
    let mut data = fetch(trimmed)?;
    if data.is_none() {
        let lower = trimmed.to_lowercase();
        if lower != trimmed {
            data = fetch(&lower)?;
            headword = lower;
        }
    }

    let Some(map) = data else {
        return Ok(Vec::new());
    };
    let sections = map
        .get(&lang_key)
        .or_else(|| map.get(base_lang))
        .map(|v| v.as_slice())
        .unwrap_or(&[]);

    let mut results = Vec::new();
    for section in sections {
        let pos = section
            .part_of_speech
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());
        for def in section.definitions.as_deref().unwrap_or(&[]) {
            let Some(raw_def) = &def.definition else {
                continue;
            };
            let clean = strip_html(raw_def);
            if clean.is_empty() {
                continue;
            }
            let examples: Vec<String> = def
                .examples
                .as_deref()
                .unwrap_or(&[])
                .iter()
                .map(|e| strip_html(e))
                .filter(|e| !e.is_empty())
                .collect();
            let extra = if examples.is_empty() {
                None
            } else {
                Some(format!(
                    "Examples:\n{}",
                    examples
                        .iter()
                        .map(|e| format!("- {e}"))
                        .collect::<Vec<_>>()
                        .join("\n")
                ))
            };
            results.push(DictionaryLookupResult {
                provider_id: "wiktionary".to_string(),
                provider_name: "Wiktionary".to_string(),
                headword: headword.clone(),
                part_of_speech: pos.clone(),
                definition: clean,
                extra,
            });
            if results.len() >= max_results {
                return Ok(results);
            }
        }
    }
    Ok(results)
}

#[derive(Debug, Clone)]
pub struct StarDictIfo {
    pub bookname: String,
    pub idx_offset_bits: u32,
    pub sametypesequence: Option<String>,
}

#[derive(Debug, Clone)]
struct IdxEntry {
    word: String,
    offset: usize,
    size: usize,
}

fn maybe_gunzip(bytes: &[u8]) -> Result<Vec<u8>, String> {
    if bytes.len() >= 2 && bytes[0] == 0x1f && bytes[1] == 0x8b {
        let mut decoder = GzDecoder::new(bytes);
        let mut out = Vec::new();
        decoder
            .read_to_end(&mut out)
            .map_err(|e| format!("Failed to decompress gzip StarDict data: {e}"))?;
        Ok(out)
    } else {
        Ok(bytes.to_vec())
    }
}

pub fn parse_stardict_ifo(ifo_text: &str) -> Result<StarDictIfo, String> {
    let mut bookname = None;
    let mut idx_offset_bits = 32u32;
    let mut sametypesequence = None;

    for line in ifo_text.lines() {
        if let Some((k, v)) = line.split_once('=') {
            match k.trim().to_lowercase().as_str() {
                "bookname" => bookname = Some(v.trim().to_string()),
                "idxoffsetbits" if v.trim() == "64" => idx_offset_bits = 64,
                "sametypesequence" => {
                    let t = v.trim();
                    if !t.is_empty() {
                        sametypesequence = Some(t.to_string());
                    }
                }
                _ => {}
            }
        }
    }

    let Some(bookname) = bookname else {
        return Err("StarDict .ifo is missing required \"bookname\".".to_string());
    };
    Ok(StarDictIfo {
        bookname,
        idx_offset_bits,
        sametypesequence,
    })
}

pub struct StarDictReader {
    pub ifo: StarDictIfo,
    entries: Vec<IdxEntry>,
    dict_bytes: Vec<u8>,
}

impl StarDictReader {
    pub fn from_bytes(ifo_text: &str, raw_idx: &[u8], raw_dict: &[u8]) -> Result<Self, String> {
        let ifo = parse_stardict_ifo(ifo_text)?;
        let idx = maybe_gunzip(raw_idx)?;
        let dict_bytes = maybe_gunzip(raw_dict)?;
        let offset_width = if ifo.idx_offset_bits == 64 { 8 } else { 4 };

        let mut entries = Vec::new();
        let mut pos = 0usize;
        while pos < idx.len() {
            let Some(nul_rel) = idx[pos..].iter().position(|&b| b == 0) else {
                break;
            };
            let word = String::from_utf8_lossy(&idx[pos..pos + nul_rel]).to_string();
            pos += nul_rel + 1;
            if pos + offset_width + 4 > idx.len() {
                break;
            }
            let offset = if offset_width == 8 {
                u64::from_be_bytes(idx[pos..pos + 8].try_into().unwrap()) as usize
            } else {
                u32::from_be_bytes(idx[pos..pos + 4].try_into().unwrap()) as usize
            };
            pos += offset_width;
            let size = u32::from_be_bytes(idx[pos..pos + 4].try_into().unwrap()) as usize;
            pos += 4;
            entries.push(IdxEntry { word, offset, size });
        }

        Ok(Self {
            ifo,
            entries,
            dict_bytes,
        })
    }

    pub fn word_count(&self) -> usize {
        self.entries.len()
    }

    pub fn lookup(&self, term: &str, max_results: usize) -> Vec<(String, String)> {
        let trimmed = term.trim();
        if trimmed.is_empty() {
            return Vec::new();
        }
        let lower = trimmed.to_lowercase();
        let mut hits: Vec<(String, String)> = Vec::new();

        // Exact pass first
        for entry in &self.entries {
            if entry.word == trimmed {
                if let Some(def) = self.decode_entry(entry) {
                    hits.push((entry.word.clone(), def));
                    if hits.len() >= max_results {
                        return hits;
                    }
                }
            }
        }
        if !hits.is_empty() {
            return hits;
        }
        // Case-insensitive fallback
        for entry in &self.entries {
            if entry.word.to_lowercase() == lower {
                if let Some(def) = self.decode_entry(entry) {
                    hits.push((entry.word.clone(), def));
                    if hits.len() >= max_results {
                        return hits;
                    }
                }
            }
        }
        hits
    }

    fn decode_entry(&self, entry: &IdxEntry) -> Option<String> {
        let end = entry.offset.saturating_add(entry.size).min(self.dict_bytes.len());
        if entry.offset >= end {
            return None;
        }
        let slice = &self.dict_bytes[entry.offset..end];
        if self.ifo.sametypesequence.is_some() {
            let text = strip_html(&String::from_utf8_lossy(slice));
            return if text.is_empty() { None } else { Some(text) };
        }
        let mut parts = Vec::new();
        let mut pos = 0usize;
        while pos < slice.len() {
            let tag = slice[pos] as char;
            pos += 1;
            if tag.is_ascii_lowercase() {
                let nul_rel = slice[pos..].iter().position(|&b| b == 0).unwrap_or(slice.len() - pos);
                let text = strip_html(&String::from_utf8_lossy(&slice[pos..pos + nul_rel]));
                if !text.is_empty() {
                    parts.push(text);
                }
                pos += nul_rel + 1;
            } else {
                if pos + 4 > slice.len() {
                    break;
                }
                let blen = u32::from_be_bytes(slice[pos..pos + 4].try_into().unwrap()) as usize;
                pos += 4 + blen;
            }
        }
        if parts.is_empty() {
            None
        } else {
            Some(parts.join("\n"))
        }
    }
}

/// Lookup across enabled dictionary providers (Wiktionary + cached StarDict packs).
pub fn lookup_all_providers(
    storage: &LocalFileStorage,
    term: &str,
    language: &str,
) -> (Vec<DictionaryLookupResult>, Vec<String>) {
    let mut results = Vec::new();
    let mut errors = Vec::new();
    let lang = normalize_language_code(language);

    if let Ok(settings) = storage.get_settings() {
        if settings.wiktionary_enabled {
            match lookup_wiktionary(term, &lang, 8) {
                Ok(items) => results.extend(items),
                Err(err) => errors.push(format!("Wiktionary: {err}")),
            }
        }
    }

    if let Ok(packs) = storage.list_stardict_packs() {
        for pack in packs {
            if let Some(pack_lang) = &pack.language {
                if normalize_language_code(pack_lang) != lang {
                    continue;
                }
            }
            match lookup_stardict_pack(&pack, term) {
                Ok(items) => results.extend(items),
                Err(err) => errors.push(format!("{}: {err}", pack.bookname)),
            }
        }
    }

    (results, errors)
}

fn lookup_stardict_pack(
    pack: &StarDictCachePackWire,
    term: &str,
) -> Result<Vec<DictionaryLookupResult>, String> {
    let (idx, dict) = LocalFileStorage::decode_pack_bytes(pack)?;
    let reader = StarDictReader::from_bytes(&pack.ifo_text, &idx, &dict)?;
    Ok(reader
        .lookup(term, 5)
        .into_iter()
        .map(|(word, definition)| DictionaryLookupResult {
            provider_id: format!("stardict:{}", pack.name),
            provider_name: pack.bookname.clone(),
            headword: word,
            part_of_speech: None,
            definition,
            extra: None,
        })
        .collect())
}
