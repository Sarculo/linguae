use crate::models::{TextAnnotation, TextNoteCitation, ValidationIssue, ValidationSeverity};
use regex::Regex;
use std::collections::{BTreeMap, HashSet};
use std::sync::OnceLock;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MarkupToken {
    Text {
        value: String,
    },
    Span {
        surface: String,
        annotation_id: String,
    },
    NoteCitation {
        citation_id: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParseMarkupResult {
    pub tokens: Vec<MarkupToken>,
    pub plain_text: String,
    pub referenced_ids: Vec<String>,
    pub referenced_note_citation_ids: Vec<String>,
    pub errors: Vec<ValidationIssue>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WordSegment {
    pub text: String,
    pub start: usize,
    pub end: usize,
    pub is_word_like: bool,
}

fn id_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^[A-Za-z0-9_-]+$").expect("valid id regex"))
}

fn word_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"[\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*").expect("valid word regex")
    })
}

fn line_col(source: &str, byte_index: usize) -> (usize, usize) {
    let mut line = 1usize;
    let mut last_nl = 0usize;
    for (i, ch) in source.char_indices() {
        if i >= byte_index {
            break;
        }
        if ch == '\n' {
            line += 1;
            last_nl = i + 1;
        }
    }
    let col = source[last_nl..byte_index.min(source.len())].chars().count() + 1;
    (line, col)
}

fn push_text(tokens: &mut Vec<MarkupToken>, value: &str) {
    if value.is_empty() {
        return;
    }
    if let Some(MarkupToken::Text { value: prev }) = tokens.last_mut() {
        prev.push_str(value);
    } else {
        tokens.push(MarkupToken::Text {
            value: value.to_string(),
        });
    }
}

pub fn escape_literal_braces(text: &str) -> String {
    text.replace("{{", "\\{{")
}

pub fn escape_literal_text(text: &str) -> String {
    escape_literal_braces(text).replace("[^", "\\[^")
}

/// Single-pass parser for canonical `{{surface|id}}` and `[^id]` body markup (DEC-012, DEC-027).
pub fn parse_body_markup(body_markup: &str) -> ParseMarkupResult {
    let mut tokens: Vec<MarkupToken> = Vec::new();
    let mut plain_text = String::new();
    let mut referenced_ids: Vec<String> = Vec::new();
    let mut referenced_set: HashSet<String> = HashSet::new();
    let mut referenced_note_citation_ids: Vec<String> = Vec::new();
    let mut referenced_note_set: HashSet<String> = HashSet::new();
    let mut errors: Vec<ValidationIssue> = Vec::new();

    let mut i = 0usize;
    let len = body_markup.len();

    while i < len {
        let rest = &body_markup[i..];

        if rest.starts_with("\\{{") {
            push_text(&mut tokens, "{{");
            plain_text.push_str("{{");
            i += 3;
            continue;
        }

        if rest.starts_with("\\[^") {
            push_text(&mut tokens, "[^");
            plain_text.push_str("[^");
            i += 3;
            continue;
        }

        if rest.starts_with("[^") {
            let marker_start = i;
            let Some(rel_close) = rest[2..].find(']') else {
                let (line, col) = line_col(body_markup, marker_start);
                errors.push(ValidationIssue {
                    severity: ValidationSeverity::Error,
                    code: "UNCLOSED_NOTE_CITATION".to_string(),
                    message: "Unclosed [^ note citation marker; expected closing ].".to_string(),
                    line: Some(line),
                    column: Some(col),
                    annotation_id: None,
                    headword: None,
                });
                push_text(&mut tokens, rest);
                plain_text.push_str(rest);
                break;
            };
            let close_idx = marker_start + 2 + rel_close;
            let citation_id = body_markup[marker_start + 2..close_idx].trim().to_string();
            let marker_end = close_idx + 1;
            if !id_regex().is_match(&citation_id) {
                let (line, col) = line_col(body_markup, marker_start);
                errors.push(ValidationIssue {
                    severity: ValidationSeverity::Error,
                    code: "INVALID_NOTE_CITATION_ID".to_string(),
                    message: format!("Invalid note citation ID \"{citation_id}\"."),
                    line: Some(line),
                    column: Some(col),
                    annotation_id: if citation_id.is_empty() {
                        None
                    } else {
                        Some(citation_id)
                    },
                    headword: None,
                });
                let raw_marker = &body_markup[marker_start..marker_end];
                push_text(&mut tokens, raw_marker);
                plain_text.push_str(raw_marker);
                i = marker_end;
                continue;
            }
            tokens.push(MarkupToken::NoteCitation {
                citation_id: citation_id.clone(),
            });
            if referenced_note_set.insert(citation_id.clone()) {
                referenced_note_citation_ids.push(citation_id);
            }
            i = marker_end;
            continue;
        }

        if rest.starts_with("{{") {
            let marker_start = i;
            let mut cursor = i + 2;
            let mut close_idx: Option<usize> = None;
            let mut nested_idx: Option<usize> = None;

            while cursor < len {
                let tail = &body_markup[cursor..];
                if tail.starts_with("\\{{") {
                    cursor += 3;
                    continue;
                }
                if tail.starts_with("{{") {
                    nested_idx = Some(cursor);
                    break;
                }
                if tail.starts_with("}}") {
                    close_idx = Some(cursor);
                    break;
                }
                let ch = tail.chars().next().expect("non-empty tail");
                cursor += ch.len_utf8();
            }

            if let Some(n_idx) = nested_idx {
                let (line, col) = line_col(body_markup, n_idx);
                errors.push(ValidationIssue {
                    severity: ValidationSeverity::Error,
                    code: "NESTED_MARKER".to_string(),
                    message: "Nested {{...}} markers are not supported.".to_string(),
                    line: Some(line),
                    column: Some(col),
                    annotation_id: None,
                    headword: None,
                });
                let chunk = &body_markup[marker_start..n_idx];
                push_text(&mut tokens, chunk);
                plain_text.push_str(chunk);
                i = n_idx;
                continue;
            }

            let Some(c_idx) = close_idx else {
                let (line, col) = line_col(body_markup, marker_start);
                errors.push(ValidationIssue {
                    severity: ValidationSeverity::Error,
                    code: "UNCLOSED_MARKER".to_string(),
                    message: "Unclosed {{ marker; expected closing }}.".to_string(),
                    line: Some(line),
                    column: Some(col),
                    annotation_id: None,
                    headword: None,
                });
                let tail = &body_markup[marker_start..];
                push_text(&mut tokens, tail);
                plain_text.push_str(tail);
                break;
            };

            let raw_inner = &body_markup[marker_start + 2..c_idx];
            let marker_end = c_idx + 2;

            let Some(sep_idx) = raw_inner.rfind('|') else {
                let (line, col) = line_col(body_markup, marker_start);
                errors.push(ValidationIssue {
                    severity: ValidationSeverity::Error,
                    code: "MISSING_SEPARATOR".to_string(),
                    message: "Annotation marker is missing \"|\" separator.".to_string(),
                    line: Some(line),
                    column: Some(col),
                    annotation_id: None,
                    headword: None,
                });
                let raw_marker = &body_markup[marker_start..marker_end];
                push_text(&mut tokens, raw_marker);
                plain_text.push_str(raw_marker);
                i = marker_end;
                continue;
            };

            let surface = raw_inner[..sep_idx].replace("\\{{", "{{");
            let annotation_id = raw_inner[sep_idx + 1..].trim().to_string();

            if surface.trim().is_empty() {
                let (line, col) = line_col(body_markup, marker_start);
                errors.push(ValidationIssue {
                    severity: ValidationSeverity::Error,
                    code: "EMPTY_SURFACE".to_string(),
                    message: "Annotation marker surface text must not be empty.".to_string(),
                    line: Some(line),
                    column: Some(col),
                    annotation_id: if annotation_id.is_empty() {
                        None
                    } else {
                        Some(annotation_id)
                    },
                    headword: None,
                });
                i = marker_end;
                continue;
            }

            if !id_regex().is_match(&annotation_id) {
                let (line, col) = line_col(body_markup, marker_start);
                errors.push(ValidationIssue {
                    severity: ValidationSeverity::Error,
                    code: "INVALID_ANNOTATION_ID".to_string(),
                    message: format!("Invalid annotation ID \"{annotation_id}\"."),
                    line: Some(line),
                    column: Some(col),
                    annotation_id: if annotation_id.is_empty() {
                        None
                    } else {
                        Some(annotation_id)
                    },
                    headword: None,
                });
                push_text(&mut tokens, &surface);
                plain_text.push_str(&surface);
                i = marker_end;
                continue;
            }

            plain_text.push_str(&surface);
            tokens.push(MarkupToken::Span {
                surface,
                annotation_id: annotation_id.clone(),
            });
            if referenced_set.insert(annotation_id.clone()) {
                referenced_ids.push(annotation_id);
            }
            i = marker_end;
            continue;
        }

        let next_rel = ["\\{{", "{{", "\\[^", "[^"]
            .into_iter()
            .filter_map(|pat| rest.find(pat))
            .min()
            .unwrap_or(rest.len());
        let chunk = &rest[..next_rel];
        push_text(&mut tokens, chunk);
        plain_text.push_str(chunk);
        i += next_rel;
    }

    ParseMarkupResult {
        tokens,
        plain_text,
        referenced_ids,
        referenced_note_citation_ids,
        errors,
    }
}

pub fn serialize_body_markup(tokens: &[MarkupToken]) -> String {
    let mut out = String::new();
    for token in tokens {
        match token {
            MarkupToken::Text { value } => out.push_str(&escape_literal_text(value)),
            MarkupToken::Span {
                surface,
                annotation_id,
            } => {
                out.push_str("{{");
                out.push_str(&escape_literal_braces(surface));
                out.push('|');
                out.push_str(annotation_id);
                out.push_str("}}");
            }
            MarkupToken::NoteCitation { citation_id } => {
                out.push_str("[^");
                out.push_str(citation_id);
                out.push(']');
            }
        }
    }
    out
}

pub fn validate_markup_against_annotations<'a>(
    body_markup: &str,
    annotation_ids: impl IntoIterator<Item = &'a str>,
) -> Vec<ValidationIssue> {
    validate_markup_against_annotations_and_notes(body_markup, annotation_ids, std::iter::empty())
}

pub fn validate_markup_against_annotations_and_notes<'a>(
    body_markup: &str,
    annotation_ids: impl IntoIterator<Item = &'a str>,
    note_citation_ids: impl IntoIterator<Item = &'a str>,
) -> Vec<ValidationIssue> {
    let parsed = parse_body_markup(body_markup);
    let mut issues = parsed.errors;
    let defined: HashSet<String> = annotation_ids.into_iter().map(|s| s.to_string()).collect();
    let referenced: HashSet<String> = parsed.referenced_ids.iter().cloned().collect();

    for ref_id in &parsed.referenced_ids {
        if !defined.contains(ref_id) {
            issues.push(ValidationIssue {
                severity: ValidationSeverity::Error,
                code: "MISSING_ANNOTATION_DEFINITION".to_string(),
                message: format!(
                    "Body references annotation ID \"{ref_id}\", but no matching entry exists in annotations."
                ),
                line: None,
                column: None,
                annotation_id: Some(ref_id.clone()),
                headword: None,
            });
        }
    }

    for def_id in &defined {
        if !referenced.contains(def_id) {
            issues.push(ValidationIssue {
                severity: ValidationSeverity::Warning,
                code: "UNUSED_ANNOTATION_DEFINITION".to_string(),
                message: format!(
                    "Annotation ID \"{def_id}\" is defined but not referenced in the body text."
                ),
                line: None,
                column: None,
                annotation_id: Some(def_id.clone()),
                headword: None,
            });
        }
    }

    let defined_notes: HashSet<String> = note_citation_ids.into_iter().map(|s| s.to_string()).collect();
    let referenced_notes: HashSet<String> = parsed.referenced_note_citation_ids.iter().cloned().collect();

    for ref_id in &parsed.referenced_note_citation_ids {
        if !defined_notes.contains(ref_id) {
            issues.push(ValidationIssue {
                severity: ValidationSeverity::Error,
                code: "MISSING_NOTE_CITATION_DEFINITION".to_string(),
                message: format!(
                    "Body references note citation \"[^{ref_id}]\", but no matching entry exists in ---notes---."
                ),
                line: None,
                column: None,
                annotation_id: Some(ref_id.clone()),
                headword: None,
            });
        }
    }

    for def_id in &defined_notes {
        if !referenced_notes.contains(def_id) {
            issues.push(ValidationIssue {
                severity: ValidationSeverity::Warning,
                code: "UNUSED_NOTE_CITATION_DEFINITION".to_string(),
                message: format!(
                    "Note citation ID \"{def_id}\" is defined in ---notes--- but not referenced in the body text."
                ),
                line: None,
                column: None,
                annotation_id: Some(def_id.clone()),
                headword: None,
            });
        }
    }

    issues
}

pub fn next_annotation_id(annotations: &BTreeMap<String, TextAnnotation>) -> String {
    let max_id = annotations
        .keys()
        .filter_map(|k| k.parse::<u64>().ok())
        .max()
        .unwrap_or(0);
    (max_id + 1).to_string()
}

pub fn next_note_citation_id(note_citations: &BTreeMap<String, TextNoteCitation>) -> String {
    let max_id = note_citations
        .keys()
        .filter_map(|k| k.strip_prefix('n')?.parse::<u64>().ok())
        .max()
        .unwrap_or(0);
    format!("n{}", max_id + 1)
}

pub fn wrap_plain_text_range_in_markup(
    body_markup: &str,
    plain_start: usize,
    plain_end: usize,
    annotation_id: &str,
) -> Result<String, String> {
    if !id_regex().is_match(annotation_id) {
        return Err(format!("Invalid annotation ID \"{annotation_id}\"."));
    }
    if plain_end <= plain_start {
        return Err("Selected range must be non-empty.".to_string());
    }
    let parsed = parse_body_markup(body_markup);
    if let Some(first) = parsed.errors.first() {
        return Err(first.message.clone());
    }

    let mut next_tokens: Vec<MarkupToken> = Vec::new();
    let mut cursor = 0usize;
    let mut wrapped = false;

    for token in parsed.tokens {
        if matches!(token, MarkupToken::NoteCitation { .. }) {
            next_tokens.push(token);
            continue;
        }
        let token_text = match &token {
            MarkupToken::Text { value } => value.as_str(),
            MarkupToken::Span { surface, .. } => surface.as_str(),
            MarkupToken::NoteCitation { .. } => "",
        };
        let token_start = cursor;
        let token_end = cursor + token_text.len();

        if !wrapped && plain_start < token_end && plain_end > token_start {
            match token {
                MarkupToken::Span { .. } => {
                    return Err("Selection overlaps an existing annotation.".to_string());
                }
                MarkupToken::NoteCitation { .. } => {
                    next_tokens.push(token);
                }
                MarkupToken::Text { value } => {
                    if plain_start < token_start || plain_end > token_end {
                        return Err("Selection crosses an annotation boundary.".to_string());
                    }
                    let rel_start = plain_start - token_start;
                    let rel_end = plain_end - token_start;
                    let before = &value[..rel_start];
                    let surface = &value[rel_start..rel_end];
                    let after = &value[rel_end..];
                    if surface.trim().is_empty() {
                        return Err("Selected text cannot be only whitespace.".to_string());
                    }
                    if !before.is_empty() {
                        next_tokens.push(MarkupToken::Text {
                            value: before.to_string(),
                        });
                    }
                    next_tokens.push(MarkupToken::Span {
                        surface: surface.to_string(),
                        annotation_id: annotation_id.to_string(),
                    });
                    if !after.is_empty() {
                        next_tokens.push(MarkupToken::Text {
                            value: after.to_string(),
                        });
                    }
                    wrapped = true;
                }
            }
        } else {
            next_tokens.push(token);
        }
        cursor = token_end;
    }

    if !wrapped {
        return Err("Could not locate selected range in text.".to_string());
    }
    Ok(serialize_body_markup(&next_tokens))
}

pub fn insert_note_citation_at_plain_offset(
    body_markup: &str,
    plain_offset: usize,
    citation_id: &str,
) -> Result<String, String> {
    if !id_regex().is_match(citation_id) {
        return Err(format!("Invalid note citation ID \"{citation_id}\"."));
    }
    let parsed = parse_body_markup(body_markup);
    if let Some(first) = parsed.errors.first() {
        return Err(first.message.clone());
    }
    if plain_offset > parsed.plain_text.len() {
        return Err("Citation position exceeds text length.".to_string());
    }

    let mut next_tokens: Vec<MarkupToken> = Vec::new();
    let citation = MarkupToken::NoteCitation {
        citation_id: citation_id.to_string(),
    };
    let mut cursor = 0usize;
    let mut inserted = false;
    let mut idx = 0usize;

    while idx < parsed.tokens.len() {
        let token = parsed.tokens[idx].clone();
        if matches!(token, MarkupToken::NoteCitation { .. }) {
            next_tokens.push(token);
            idx += 1;
            continue;
        }
        let token_text = match &token {
            MarkupToken::Text { value } => value.as_str(),
            MarkupToken::Span { surface, .. } => surface.as_str(),
            MarkupToken::NoteCitation { .. } => "",
        };
        let token_start = cursor;
        let token_end = cursor + token_text.len();

        if !inserted && plain_offset == token_start {
            next_tokens.push(citation.clone());
            inserted = true;
        }

        if !inserted && plain_offset > token_start && plain_offset < token_end {
            if let MarkupToken::Text { value } = token {
                let rel = plain_offset - token_start;
                let before = &value[..rel];
                let after = &value[rel..];
                if !before.is_empty() {
                    next_tokens.push(MarkupToken::Text {
                        value: before.to_string(),
                    });
                }
                next_tokens.push(citation.clone());
                if !after.is_empty() {
                    next_tokens.push(MarkupToken::Text {
                        value: after.to_string(),
                    });
                }
                inserted = true;
                cursor = token_end;
                idx += 1;
                continue;
            }
        }

        next_tokens.push(token);
        cursor = token_end;
        idx += 1;

        if !inserted && plain_offset == token_end {
            while idx < parsed.tokens.len()
                && matches!(parsed.tokens[idx], MarkupToken::NoteCitation { .. })
            {
                next_tokens.push(parsed.tokens[idx].clone());
                idx += 1;
            }
            next_tokens.push(citation.clone());
            inserted = true;
        }
    }

    if !inserted {
        next_tokens.push(citation);
    }

    Ok(serialize_body_markup(&next_tokens))
}

pub fn remove_annotation_from_markup(body_markup: &str, annotation_id: &str) -> String {
    let parsed = parse_body_markup(body_markup);
    let mut next_tokens: Vec<MarkupToken> = Vec::new();
    for token in parsed.tokens {
        match token {
            MarkupToken::Span {
                surface,
                annotation_id: id,
            } if id == annotation_id => push_text(&mut next_tokens, &surface),
            other => next_tokens.push(other),
        }
    }
    serialize_body_markup(&next_tokens)
}

pub fn remove_note_citation_from_markup(body_markup: &str, citation_id: &str) -> String {
    let parsed = parse_body_markup(body_markup);
    let next_tokens: Vec<MarkupToken> = parsed
        .tokens
        .into_iter()
        .filter(|t| !matches!(t, MarkupToken::NoteCitation { citation_id: id } if id == citation_id))
        .collect();
    serialize_body_markup(&next_tokens)
}

/// Script-general Unicode word segmenter returning byte ranges.
pub fn segment_plain_text(text: &str) -> Vec<WordSegment> {
    let mut segments = Vec::new();
    let mut last = 0usize;
    for m in word_regex().find_iter(text) {
        if m.start() > last {
            segments.push(WordSegment {
                text: text[last..m.start()].to_string(),
                start: last,
                end: m.start(),
                is_word_like: false,
            });
        }
        segments.push(WordSegment {
            text: m.as_str().to_string(),
            start: m.start(),
            end: m.end(),
            is_word_like: true,
        });
        last = m.end();
    }
    if last < text.len() {
        segments.push(WordSegment {
            text: text[last..].to_string(),
            start: last,
            end: text.len(),
            is_word_like: false,
        });
    }
    segments
}
