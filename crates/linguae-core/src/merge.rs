use crate::models::{
    now_iso_utc, DictionaryEntry, DictionaryFile, LocalConflict, ProposedDictionaryEntry,
};
use crate::normalize::{
    normalize_explanation_for_comparison, normalize_headword_display, normalize_headword_key,
    normalize_language_code,
};
use chrono::DateTime;
use std::collections::{BTreeMap, HashSet};
use uuid::Uuid;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ImportMergeSummary {
    pub added: usize,
    pub details_filled: usize,
    pub unchanged: usize,
    pub conflicts: usize,
    pub skipped_empty: usize,
}

#[derive(Debug, Clone)]
pub struct ApplyDictionaryImportResult {
    pub dictionary: DictionaryFile,
    /// Strictly local-only conflicts; NEVER embedded inside DictionaryFile.
    pub new_conflicts: Vec<LocalConflict>,
    pub summary: ImportMergeSummary,
}

#[derive(Debug, Clone)]
pub enum ConflictResolution {
    KeepCurrent,
    UseIncoming,
    ManualMerge {
        explanation: String,
        details: Option<String>,
    },
}

pub fn create_empty_dictionary_file(language: &str, now: Option<&str>) -> DictionaryFile {
    DictionaryFile {
        schema_version: 1,
        language: normalize_language_code(language),
        entries: BTreeMap::new(),
        updated_at: now.map(|s| s.to_string()).unwrap_or_else(now_iso_utc),
    }
}

/// Safe-import merge engine (DEC-014).
pub fn apply_dictionary_import(
    existing: &DictionaryFile,
    incoming: &[ProposedDictionaryEntry],
    source_label: &str,
    now_override: Option<&str>,
) -> ApplyDictionaryImportResult {
    let now = now_override.map(|s| s.to_string()).unwrap_or_else(now_iso_utc);
    let language = normalize_language_code(&existing.language);
    let mut next_entries = existing.entries.clone();
    let mut new_conflicts = Vec::new();
    let mut summary = ImportMergeSummary::default();
    let mut mutated = false;

    for proposal in incoming {
        let display = normalize_headword_display(&proposal.headword);
        if display.is_empty() {
            summary.skipped_empty += 1;
            continue;
        }
        let key = normalize_headword_key(&display, &language);
        let inc_exp = proposal.explanation.as_deref().unwrap_or("").trim();
        let inc_det = proposal.details.as_deref().unwrap_or("").trim();

        let existing_active = next_entries
            .get(&key)
            .filter(|entry| entry.deleted_at.is_none())
            .cloned();

        let Some(current) = existing_active else {
            if inc_exp.is_empty() {
                summary.skipped_empty += 1;
                continue;
            }
            next_entries.insert(
                key,
                DictionaryEntry {
                    headword: display,
                    explanation: inc_exp.to_string(),
                    details: if inc_det.is_empty() {
                        None
                    } else {
                        Some(inc_det.to_string())
                    },
                    created_at: now.clone(),
                    updated_at: now.clone(),
                    deleted_at: None,
                },
            );
            summary.added += 1;
            mutated = true;
            continue;
        };

        let cur_det = current.details.as_deref().unwrap_or("").trim();
        if inc_exp.is_empty() {
            if cur_det.is_empty() && !inc_det.is_empty() {
                let mut updated = current;
                updated.details = Some(inc_det.to_string());
                updated.updated_at = now.clone();
                next_entries.insert(key, updated);
                summary.details_filled += 1;
                mutated = true;
            } else {
                summary.unchanged += 1;
            }
            continue;
        }

        if normalize_explanation_for_comparison(&current.explanation)
            == normalize_explanation_for_comparison(inc_exp)
        {
            if cur_det.is_empty() && !inc_det.is_empty() {
                let mut updated = current;
                updated.details = Some(inc_det.to_string());
                updated.updated_at = now.clone();
                next_entries.insert(key, updated);
                summary.details_filled += 1;
                mutated = true;
            } else {
                summary.unchanged += 1;
            }
            continue;
        }

        // Differing explanation: never overwrite; emit strictly local-only conflict.
        new_conflicts.push(LocalConflict {
            id: Uuid::new_v4().to_string(),
            language: language.clone(),
            normalized_headword: key,
            display_headword: current.headword,
            existing_explanation: current.explanation,
            existing_details: current.details,
            incoming_explanation: inc_exp.to_string(),
            incoming_details: if inc_det.is_empty() {
                None
            } else {
                Some(inc_det.to_string())
            },
            source_label: source_label.to_string(),
            detected_at: now.clone(),
        });
        summary.conflicts += 1;
    }

    ApplyDictionaryImportResult {
        dictionary: DictionaryFile {
            schema_version: 1,
            language,
            entries: next_entries,
            updated_at: if mutated {
                now
            } else {
                existing.updated_at.clone()
            },
        },
        new_conflicts,
        summary,
    }
}

pub fn resolve_local_conflict(
    dictionary: &DictionaryFile,
    conflicts: &[LocalConflict],
    conflict_id: &str,
    resolution: ConflictResolution,
    now_override: Option<&str>,
) -> (DictionaryFile, Vec<LocalConflict>) {
    let Some(target) = conflicts.iter().find(|c| c.id == conflict_id).cloned() else {
        return (dictionary.clone(), conflicts.to_vec());
    };
    let remaining: Vec<LocalConflict> = conflicts
        .iter()
        .filter(|c| c.id != conflict_id)
        .cloned()
        .collect();

    if matches!(resolution, ConflictResolution::KeepCurrent) {
        return (dictionary.clone(), remaining);
    }

    let now = now_override.map(|s| s.to_string()).unwrap_or_else(now_iso_utc);
    let mut next_dict = dictionary.clone();
    let current = next_dict.entries.get(&target.normalized_headword).cloned();
    let base_created = current
        .as_ref()
        .map(|e| e.created_at.clone())
        .unwrap_or_else(|| now.clone());
    let base_headword = current
        .as_ref()
        .map(|e| e.headword.clone())
        .unwrap_or_else(|| target.display_headword.clone());

    let updated = match resolution {
        ConflictResolution::KeepCurrent => unreachable!(),
        ConflictResolution::UseIncoming => DictionaryEntry {
            headword: base_headword,
            explanation: target.incoming_explanation,
            details: target
                .incoming_details
                .or_else(|| current.and_then(|e| e.details)),
            created_at: base_created,
            updated_at: now.clone(),
            deleted_at: None,
        },
        ConflictResolution::ManualMerge {
            explanation,
            details,
        } => DictionaryEntry {
            headword: base_headword,
            explanation: explanation.trim().to_string(),
            details: details
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            created_at: base_created,
            updated_at: now.clone(),
            deleted_at: None,
        },
    };

    next_dict
        .entries
        .insert(target.normalized_headword, updated);
    next_dict.updated_at = now;
    (next_dict, remaining)
}

fn parse_ts(iso: &str) -> i64 {
    DateTime::parse_from_rfc3339(iso)
        .map(|dt| dt.timestamp_millis())
        .unwrap_or(0)
}

/// Entry-level two-device WebDAV sync merge (DEC-017).
pub fn merge_dictionary_files(
    local: &DictionaryFile,
    remote: &DictionaryFile,
) -> Result<DictionaryFile, String> {
    if local.schema_version != 1 || remote.schema_version != 1 {
        return Err(format!(
            "Unsupported dictionary schemaVersion (local={}, remote={}).",
            local.schema_version, remote.schema_version
        ));
    }
    let local_lang = normalize_language_code(&local.language);
    let remote_lang = normalize_language_code(&remote.language);
    if local_lang != remote_lang {
        return Err(format!(
            "Cannot merge dictionaries for different languages (\"{local_lang}\" vs \"{remote_lang}\")."
        ));
    }

    let mut all_keys: HashSet<&String> = HashSet::new();
    all_keys.extend(local.entries.keys());
    all_keys.extend(remote.entries.keys());

    let mut merged = BTreeMap::new();
    let mut latest_updated = if parse_ts(&local.updated_at) >= parse_ts(&remote.updated_at) {
        local.updated_at.clone()
    } else {
        remote.updated_at.clone()
    };

    for key in all_keys {
        let winner = match (local.entries.get(key), remote.entries.get(key)) {
            (Some(l), None) => l.clone(),
            (None, Some(r)) => r.clone(),
            (Some(l), Some(r)) => {
                if parse_ts(&l.updated_at) > parse_ts(&r.updated_at) {
                    l.clone()
                } else {
                    r.clone()
                }
            }
            (None, None) => continue,
        };
        if parse_ts(&winner.updated_at) > parse_ts(&latest_updated) {
            latest_updated = winner.updated_at.clone();
        }
        merged.insert(key.clone(), winner);
    }

    Ok(DictionaryFile {
        schema_version: 1,
        language: local_lang,
        entries: merged,
        updated_at: latest_updated,
    })
}
