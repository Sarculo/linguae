use crate::markup::validate_markup_against_annotations_and_notes;
use crate::models::{
    now_iso_utc, ProposedCitedNote, ProposedDictionaryEntry, ProposedNoteEntry, TextAnnotation,
    TextDocument, TextNoteCitation, ValidationIssue, ValidationSeverity,
};
use crate::normalize::{
    normalize_headword_display, normalize_headword_key, normalize_language_code,
};
use serde_yaml::Value;
use std::collections::{BTreeMap, HashSet};
use uuid::Uuid;

#[derive(Debug, Clone)]
pub struct ParseAnnotatedTextResult {
    pub ok: bool,
    pub document: Option<TextDocument>,
    pub proposed_dictionary_entries: Vec<ProposedDictionaryEntry>,
    pub proposed_notes: Vec<ProposedCitedNote>,
    pub issues: Vec<ValidationIssue>,
}

#[derive(Debug, Clone)]
pub struct ParseDictionaryBatchResult {
    pub ok: bool,
    pub language: Option<String>,
    pub entries: Vec<ProposedDictionaryEntry>,
    pub issues: Vec<ValidationIssue>,
}

#[derive(Debug, Clone)]
pub struct ParseNotesBatchResult {
    pub ok: bool,
    pub notes: Vec<ProposedNoteEntry>,
    pub issues: Vec<ValidationIssue>,
}

fn issue_err(code: &str, message: impl Into<String>) -> ValidationIssue {
    ValidationIssue {
        severity: ValidationSeverity::Error,
        code: code.to_string(),
        message: message.into(),
        line: None,
        column: None,
        annotation_id: None,
        headword: None,
    }
}

fn yaml_key_to_string(key: &Value) -> String {
    match key {
        Value::String(s) => s.trim().to_string(),
        Value::Number(n) => n.to_string(),
        Value::Bool(b) => b.to_string(),
        other => format!("{other:?}"),
    }
}

fn opt_trimmed_str(val: Option<&Value>) -> Option<String> {
    match val {
        Some(Value::String(s)) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        }
        _ => None,
    }
}

pub fn parse_annotated_text_file(
    raw: &str,
    now_override: Option<&str>,
    id_override: Option<&str>,
) -> ParseAnnotatedTextResult {
    let mut issues = Vec::new();
    let mut proposed = Vec::new();
    let mut proposed_notes = Vec::new();
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n");

    if !normalized.starts_with("---\n") {
        issues.push(ValidationIssue {
            severity: ValidationSeverity::Error,
            code: "MISSING_FRONTMATTER".to_string(),
            message: "Annotated text must start with YAML frontmatter delimited by \"---\"."
                .to_string(),
            line: Some(1),
            column: Some(1),
            annotation_id: None,
            headword: None,
        });
        return ParseAnnotatedTextResult {
            ok: false,
            document: None,
            proposed_dictionary_entries: proposed,
            proposed_notes,
            issues,
        };
    }

    let lines: Vec<&str> = normalized.split('\n').collect();
    let Some(end_line) = (1..lines.len()).find(|&i| lines[i].trim() == "---") else {
        issues.push(issue_err(
            "UNCLOSED_FRONTMATTER",
            "Frontmatter opening \"---\" has no closing \"---\" line.",
        ));
        return ParseAnnotatedTextResult {
            ok: false,
            document: None,
            proposed_dictionary_entries: proposed,
            proposed_notes,
            issues,
        };
    };

    let fm_yaml = lines[1..end_line].join("\n");
    let rest_lines = &lines[end_line + 1..];

    let fm_value: Value = match serde_yaml::from_str(&fm_yaml) {
        Ok(v) => v,
        Err(err) => {
            issues.push(issue_err(
                "INVALID_FRONTMATTER_YAML",
                format!("Invalid frontmatter YAML: {err}"),
            ));
            return ParseAnnotatedTextResult {
                ok: false,
                document: None,
                proposed_dictionary_entries: proposed,
                proposed_notes,
                issues,
            };
        }
    };

    let Some(fm_map) = fm_value.as_mapping() else {
        issues.push(issue_err(
            "INVALID_FRONTMATTER",
            "Frontmatter must be a YAML mapping.",
        ));
        return ParseAnnotatedTextResult {
            ok: false,
            document: None,
            proposed_dictionary_entries: proposed,
            proposed_notes,
            issues,
        };
    };

    let title = opt_trimmed_str(fm_map.get(Value::String("title".into())));
    if title.is_none() {
        issues.push(issue_err(
            "MISSING_TITLE",
            "Frontmatter must include a non-empty string \"title\".",
        ));
    }

    let language = opt_trimmed_str(fm_map.get(Value::String("language".into())))
        .map(|s| normalize_language_code(&s));
    if language.is_none() {
        issues.push(issue_err(
            "MISSING_LANGUAGE",
            "Frontmatter must include a non-empty string \"language\".",
        ));
    }

    let tags = fm_map.get(Value::String("tags".into())).and_then(|v| {
        v.as_sequence().map(|seq| {
            seq.iter()
                .filter_map(|item| item.as_str().map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
        })
    }).filter(|t| !t.is_empty());

    let source = opt_trimmed_str(fm_map.get(Value::String("source".into())));

    let mut delimiters: Vec<(&str, usize)> = Vec::new();
    for (idx, line) in rest_lines.iter().enumerate() {
        let trimmed = line.trim();
        if trimmed == "---annotations---" {
            delimiters.push(("annotations", idx));
        } else if trimmed == "---notes---" {
            delimiters.push(("notes", idx));
        }
    }

    let body_raw = match delimiters.first() {
        Some((_, idx)) => rest_lines[..*idx].join("\n"),
        None => rest_lines.join("\n"),
    };
    let body_markup = body_raw
        .trim_start_matches('\n')
        .trim_end_matches('\n')
        .to_string();

    let mut ann_yaml = String::new();
    let mut notes_yaml = String::new();
    for i in 0..delimiters.len() {
        let (kind, start) = delimiters[i];
        let end = delimiters
            .get(i + 1)
            .map(|(_, idx)| *idx)
            .unwrap_or(rest_lines.len());
        let block = rest_lines[start + 1..end].join("\n").trim().to_string();
        if kind == "annotations" {
            ann_yaml = block;
        } else {
            notes_yaml = block;
        }
    }

    let now = now_override.map(|s| s.to_string()).unwrap_or_else(now_iso_utc);
    let mut annotations: BTreeMap<String, TextAnnotation> = BTreeMap::new();
    let mut note_citations: BTreeMap<String, TextNoteCitation> = BTreeMap::new();

    if !ann_yaml.is_empty() {
        let ann_val: Value = match serde_yaml::from_str(&ann_yaml) {
            Ok(v) => v,
            Err(err) => {
                issues.push(issue_err(
                    "INVALID_ANNOTATIONS_YAML",
                    format!("Invalid annotations YAML: {err}"),
                ));
                return ParseAnnotatedTextResult {
                    ok: false,
                    document: None,
                    proposed_dictionary_entries: proposed,
                    proposed_notes,
                    issues,
                };
            }
        };

        if !ann_val.is_null() {
            let Some(ann_map) = ann_val.as_mapping() else {
                issues.push(issue_err(
                    "INVALID_ANNOTATIONS_BLOCK",
                    "The ---annotations--- block must be a YAML mapping keyed by annotation ID.",
                ));
                return ParseAnnotatedTextResult {
                    ok: false,
                    document: None,
                    proposed_dictionary_entries: proposed,
                    proposed_notes,
                    issues,
                };
            };

            for (raw_key, raw_val) in ann_map {
                let id = yaml_key_to_string(raw_key);
                let Some(entry_map) = raw_val.as_mapping() else {
                    issues.push(ValidationIssue {
                        severity: ValidationSeverity::Error,
                        code: "INVALID_ANNOTATION_ENTRY".to_string(),
                        message: format!("Annotation \"{id}\" must be a YAML mapping."),
                        line: None,
                        column: None,
                        annotation_id: Some(id),
                        headword: None,
                    });
                    continue;
                };

                let raw_lemma = opt_trimmed_str(entry_map.get(Value::String("lemma".into())));
                let here = opt_trimmed_str(entry_map.get(Value::String("here".into())));
                let explanation =
                    opt_trimmed_str(entry_map.get(Value::String("explanation".into())));
                let details = opt_trimmed_str(entry_map.get(Value::String("details".into())));

                if explanation.is_some() && raw_lemma.is_none() {
                    issues.push(ValidationIssue {
                        severity: ValidationSeverity::Warning,
                        code: "EXPLANATION_WITHOUT_LEMMA".to_string(),
                        message: format!(
                            "Annotation \"{id}\" specifies \"explanation\" without \"lemma\"."
                        ),
                        line: None,
                        column: None,
                        annotation_id: Some(id.clone()),
                        headword: None,
                    });
                }

                let lemma_key = match (&raw_lemma, &language) {
                    (Some(l), Some(lang)) => Some(normalize_headword_key(l, lang)),
                    _ => None,
                };

                annotations.insert(
                    id.clone(),
                    TextAnnotation {
                        lemma: lemma_key,
                        here,
                        created_at: now.clone(),
                        updated_at: now.clone(),
                    },
                );

                if let Some(l) = raw_lemma {
                    if explanation.is_some() || details.is_some() {
                        proposed.push(ProposedDictionaryEntry {
                            headword: normalize_headword_display(&l),
                            explanation,
                            details,
                        });
                    }
                }
            }
        }
    }

    if !notes_yaml.is_empty() {
        let notes_val: Value = match serde_yaml::from_str(&notes_yaml) {
            Ok(v) => v,
            Err(err) => {
                issues.push(issue_err(
                    "INVALID_NOTES_YAML",
                    format!("Invalid notes YAML: {err}"),
                ));
                return ParseAnnotatedTextResult {
                    ok: false,
                    document: None,
                    proposed_dictionary_entries: proposed,
                    proposed_notes,
                    issues,
                };
            }
        };

        if !notes_val.is_null() {
            let Some(notes_map) = notes_val.as_mapping() else {
                issues.push(issue_err(
                    "INVALID_NOTES_BLOCK",
                    "The ---notes--- block must be a YAML mapping keyed by note citation ID.",
                ));
                return ParseAnnotatedTextResult {
                    ok: false,
                    document: None,
                    proposed_dictionary_entries: proposed,
                    proposed_notes,
                    issues,
                };
            };

            for (raw_key, raw_val) in notes_map {
                let citation_id = yaml_key_to_string(raw_key);
                note_citations.insert(
                    citation_id.clone(),
                    TextNoteCitation {
                        note_id: None,
                        created_at: now.clone(),
                        updated_at: now.clone(),
                    },
                );
                let Some(entry_map) = raw_val.as_mapping() else {
                    issues.push(issue_err(
                        "INVALID_NOTE_ENTRY",
                        format!("Note citation \"{citation_id}\" must be a YAML mapping."),
                    ));
                    continue;
                };
                let Some(header) = opt_trimmed_str(entry_map.get(Value::String("header".into())))
                else {
                    issues.push(issue_err(
                        "MISSING_NOTE_HEADER",
                        format!(
                            "Note citation \"{citation_id}\" must include a non-empty string \"header\"."
                        ),
                    ));
                    continue;
                };
                let content = opt_trimmed_str(entry_map.get(Value::String("content".into())))
                    .unwrap_or_default();
                proposed_notes.push(ProposedCitedNote {
                    citation_id,
                    header,
                    content,
                });
            }
        }
    }

    let markup_issues = validate_markup_against_annotations_and_notes(
        &body_markup,
        annotations.keys().map(|s| s.as_str()),
        note_citations.keys().map(|s| s.as_str()),
    );
    issues.extend(markup_issues);

    let has_error = issues
        .iter()
        .any(|i| i.severity == ValidationSeverity::Error);
    if has_error {
        return ParseAnnotatedTextResult {
            ok: false,
            document: None,
            proposed_dictionary_entries: proposed,
            proposed_notes,
            issues,
        };
    }

    let doc = TextDocument {
        schema_version: 1,
        id: id_override
            .map(|s| s.to_string())
            .unwrap_or_else(|| Uuid::new_v4().to_string()),
        title: title.unwrap_or_default(),
        language: language.unwrap_or_default(),
        tags,
        source,
        body_markup,
        annotations,
        note_citations,
        created_at: now.clone(),
        updated_at: now,
        deleted_at: None,
    };

    ParseAnnotatedTextResult {
        ok: true,
        document: Some(doc),
        proposed_dictionary_entries: proposed,
        proposed_notes,
        issues,
    }
}

pub fn parse_dictionary_batch_file(raw: &str, format: &str) -> ParseDictionaryBatchResult {
    let mut issues = Vec::new();
    let mut entries = Vec::new();
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n");
    let trimmed = normalized.trim();

    if trimmed.is_empty() {
        issues.push(issue_err("EMPTY_FILE", "Dictionary batch file is empty."));
        return ParseDictionaryBatchResult {
            ok: false,
            language: None,
            entries,
            issues,
        };
    }

    let effective_fmt = match format {
        "yaml" | "json" => format,
        _ => {
            if trimmed.starts_with('{') || trimmed.starts_with('[') {
                "json"
            } else {
                "yaml"
            }
        }
    };

    let value: serde_json::Value = if effective_fmt == "json" {
        match serde_json::from_str(trimmed) {
            Ok(v) => v,
            Err(err) => {
                issues.push(issue_err("INVALID_JSON", format!("Invalid JSON: {err}")));
                return ParseDictionaryBatchResult {
                    ok: false,
                    language: None,
                    entries,
                    issues,
                };
            }
        }
    } else {
        match serde_yaml::from_str(trimmed) {
            Ok(v) => v,
            Err(err) => {
                issues.push(issue_err("INVALID_YAML", format!("Invalid YAML: {err}")));
                return ParseDictionaryBatchResult {
                    ok: false,
                    language: None,
                    entries,
                    issues,
                };
            }
        }
    };

    let Some(obj) = value.as_object() else {
        issues.push(issue_err(
            "INVALID_BATCH_ROOT",
            "Dictionary batch must be an object with \"language\" and \"entries\".",
        ));
        return ParseDictionaryBatchResult {
            ok: false,
            language: None,
            entries,
            issues,
        };
    };

    let language = obj
        .get("language")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(normalize_language_code);
    if language.is_none() {
        issues.push(issue_err(
            "MISSING_LANGUAGE",
            "Dictionary batch must include a non-empty string \"language\".",
        ));
    }

    let Some(arr) = obj.get("entries").and_then(|v| v.as_array()) else {
        issues.push(issue_err(
            "INVALID_ENTRIES",
            "Dictionary batch must include an \"entries\" array.",
        ));
        return ParseDictionaryBatchResult {
            ok: false,
            language,
            entries,
            issues,
        };
    };

    let mut seen: HashSet<String> = HashSet::new();
    for (idx, item) in arr.iter().enumerate() {
        let Some(entry_obj) = item.as_object() else {
            issues.push(issue_err(
                "INVALID_ENTRY",
                format!("Entry at index {idx} must be an object."),
            ));
            continue;
        };

        let Some(raw_hw) = entry_obj
            .get("headword")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            issues.push(issue_err(
                "MISSING_HEADWORD",
                format!("Entry at index {idx} is missing \"headword\"."),
            ));
            continue;
        };

        let Some(explanation) = entry_obj
            .get("explanation")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            issues.push(ValidationIssue {
                severity: ValidationSeverity::Error,
                code: "MISSING_EXPLANATION".to_string(),
                message: format!("Entry \"{raw_hw}\" is missing \"explanation\"."),
                line: None,
                column: None,
                annotation_id: None,
                headword: Some(raw_hw.to_string()),
            });
            continue;
        };

        let details = entry_obj
            .get("details")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());

        let display = normalize_headword_display(raw_hw);
        let key = normalize_headword_key(&display, language.as_deref().unwrap_or("und"));
        if !seen.insert(key) {
            issues.push(ValidationIssue {
                severity: ValidationSeverity::Warning,
                code: "DUPLICATE_IN_BATCH".to_string(),
                message: format!(
                    "Duplicate headword \"{display}\" in import batch; keeping first occurrence."
                ),
                line: None,
                column: None,
                annotation_id: None,
                headword: Some(display),
            });
            continue;
        }

        entries.push(ProposedDictionaryEntry {
            headword: display,
            explanation: Some(explanation.to_string()),
            details,
        });
    }

    let has_error = issues
        .iter()
        .any(|i| i.severity == ValidationSeverity::Error);
    ParseDictionaryBatchResult {
        ok: !has_error && language.is_some(),
        language,
        entries,
        issues,
    }
}

pub fn parse_notes_batch_file(raw: &str, format: &str) -> ParseNotesBatchResult {
    let mut issues = Vec::new();
    let mut notes = Vec::new();
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n");
    let trimmed = normalized.trim();

    if trimmed.is_empty() {
        issues.push(issue_err("EMPTY_FILE", "Notes batch file is empty."));
        return ParseNotesBatchResult {
            ok: false,
            notes,
            issues,
        };
    }

    let effective_fmt = match format {
        "yaml" | "json" => format,
        _ => {
            if trimmed.starts_with('{') || trimmed.starts_with('[') {
                "json"
            } else {
                "yaml"
            }
        }
    };

    let value: serde_json::Value = if effective_fmt == "json" {
        match serde_json::from_str(trimmed) {
            Ok(v) => v,
            Err(err) => {
                issues.push(issue_err("INVALID_JSON", format!("Invalid JSON: {err}")));
                return ParseNotesBatchResult {
                    ok: false,
                    notes,
                    issues,
                };
            }
        }
    } else {
        match serde_yaml::from_str(trimmed) {
            Ok(v) => v,
            Err(err) => {
                issues.push(issue_err("INVALID_YAML", format!("Invalid YAML: {err}")));
                return ParseNotesBatchResult {
                    ok: false,
                    notes,
                    issues,
                };
            }
        }
    };

    let Some(obj) = value.as_object() else {
        issues.push(issue_err(
            "INVALID_BATCH_ROOT",
            "Notes batch must be an object containing a \"notes\" array.",
        ));
        return ParseNotesBatchResult {
            ok: false,
            notes,
            issues,
        };
    };

    let Some(arr) = obj.get("notes").and_then(|v| v.as_array()) else {
        issues.push(issue_err(
            "INVALID_NOTES_LIST",
            "Notes batch must include a \"notes\" array.",
        ));
        return ParseNotesBatchResult {
            ok: false,
            notes,
            issues,
        };
    };

    let mut seen: HashSet<String> = HashSet::new();
    for (idx, item) in arr.iter().enumerate() {
        let Some(note_obj) = item.as_object() else {
            issues.push(issue_err(
                "INVALID_NOTE_ENTRY",
                format!("Note at index {idx} must be an object."),
            ));
            continue;
        };

        let Some(header) = note_obj
            .get("header")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            issues.push(issue_err(
                "MISSING_NOTE_HEADER",
                format!("Note at index {idx} is missing \"header\"."),
            ));
            continue;
        };

        let content = note_obj
            .get("content")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .unwrap_or("")
            .to_string();

        let dedupe_key = format!("{}\n---\n{}", header.to_lowercase(), content);
        if !seen.insert(dedupe_key) {
            issues.push(ValidationIssue {
                severity: ValidationSeverity::Warning,
                code: "DUPLICATE_IN_BATCH".to_string(),
                message: format!(
                    "Duplicate note \"{header}\" in import batch; keeping first occurrence."
                ),
                line: None,
                column: None,
                annotation_id: None,
                headword: None,
            });
            continue;
        }

        notes.push(ProposedNoteEntry {
            header: header.to_string(),
            content,
        });
    }

    let has_error = issues
        .iter()
        .any(|i| i.severity == ValidationSeverity::Error);
    ParseNotesBatchResult {
        ok: !has_error,
        notes,
        issues,
    }
}
