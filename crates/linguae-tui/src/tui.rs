use crate::cli::{import_file, load_sample_text, ImportKind};
use crossterm::{
    event::{self, DisableMouseCapture, EnableMouseCapture, Event, KeyCode, KeyModifiers},
    execute,
    terminal::{disable_raw_mode, enable_raw_mode, EnterAlternateScreen, LeaveAlternateScreen},
};
use linguae_core::{
    create_empty_dictionary_file, lookup_all_providers, next_annotation_id,
    normalize_headword_display, normalize_headword_key, now_iso_utc, parse_body_markup,
    remove_annotation_from_markup, resolve_local_conflict, run_sync, segment_plain_text,
    validate_markup_against_annotations, wrap_plain_text_range_in_markup, AppSettings,
    ConflictResolution, DictionaryEntry, DictionaryFile, DictionaryLookupResult, LocalConflict,
    MarkupToken, TextAnnotation, TextDocument, WebDavClient,
};
use ratatui::{
    backend::CrosstermBackend,
    layout::{Constraint, Direction, Layout, Rect},
    style::{Color, Modifier, Style},
    text::{Line, Span},
    widgets::{Block, Borders, Clear, List, ListItem, ListState, Paragraph, Tabs, Wrap},
    Frame, Terminal,
};
use std::collections::BTreeMap;
use std::io;
use std::path::PathBuf;

// UI copy constants — verified in unit tests to never contain forbidden words.
pub const LABEL_EXPLANATION: &str = "Explanation";
pub const LABEL_HERE: &str = "Here:";
pub const LABEL_DETAILS: &str = "Details";
pub const LABEL_EDIT: &str = "Edit";
pub const LABEL_IMPORT_FROM: &str = "Import Explanation From…";
pub const LABEL_EDIT_TEXT: &str = "Edit Text";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Tab {
    Texts,
    Dictionary,
    Import,
    Settings,
}

#[derive(Debug, Clone)]
struct ReadableToken {
    surface: String,
    annotation_id: Option<String>,
    plain_start: usize,
    plain_end: usize,
    selectable: bool,
}

#[derive(Debug, Clone)]
struct PopoverState {
    surface: String,
    annotation_id: Option<String>,
    plain_start: usize,
    plain_end: usize,
    editing: bool,
    show_details: bool,
    show_lookup: bool,
    edit_field: usize, // 0=lemma, 1=explanation, 2=here, 3=details
    edit_lemma: String,
    edit_explanation: String,
    edit_here: String,
    edit_details: String,
    lookup_results: Vec<DictionaryLookupResult>,
    lookup_idx: usize,
    lookup_error: Option<String>,
}

struct App {
    storage: LocalFileStorage,
    tab: Tab,
    texts: Vec<TextDocument>,
    dicts: BTreeMap<String, DictionaryFile>,
    conflicts: Vec<LocalConflict>,
    settings: AppSettings,
    webdav_password: String,
    status: String,

    // Texts / Reader state
    library_idx: usize,
    active_text_id: Option<String>,
    show_highlights: bool, // ALWAYS false initially (DEC-009)
    reader_tokens: Vec<ReadableToken>,
    reader_cursor: usize,
    popover: Option<PopoverState>,
    editing_body: Option<String>,

    // Dictionary state
    dict_conflicts_tab: bool,
    dict_lang: String,
    dict_idx: usize,
    conflict_idx: usize,

    // Import state
    import_path: String,

    // Settings state
    settings_field: usize,
    should_quit: bool,
}

use linguae_core::LocalFileStorage;

impl App {
    fn new(storage: LocalFileStorage) -> Result<Self, String> {
        let settings = storage.get_settings()?;
        let show_highlights = settings.show_highlights_by_default;
        let mut app = Self {
            storage,
            tab: Tab::Texts,
            texts: Vec::new(),
            dicts: BTreeMap::new(),
            conflicts: Vec::new(),
            settings,
            webdav_password: String::new(),
            status: "Ready. Pure clean reading — press [h] inside a text to toggle highlights.".into(),
            library_idx: 0,
            active_text_id: None,
            show_highlights,
            reader_tokens: Vec::new(),
            reader_cursor: 0,
            popover: None,
            editing_body: None,
            dict_conflicts_tab: false,
            dict_lang: "de".into(),
            dict_idx: 0,
            conflict_idx: 0,
            import_path: String::new(),
            settings_field: 0,
            should_quit: false,
        };
        app.reload()?;
        Ok(app)
    }

    fn reload(&mut self) -> Result<(), String> {
        self.texts = self.storage.list_texts(false)?;
        self.dicts.clear();
        for d in self.storage.list_dictionaries()? {
            self.dicts.insert(d.language.clone(), d);
        }
        self.conflicts = self.storage.list_conflicts()?;
        self.settings = self.storage.get_settings()?;
        self.webdav_password = self.storage.get_webdav_password()?;
        if !self.dicts.contains_key(&self.dict_lang) {
            if let Some(first) = self.dicts.keys().next() {
                self.dict_lang = first.clone();
            }
        }
        if self.library_idx >= self.texts.len() && !self.texts.is_empty() {
            self.library_idx = self.texts.len() - 1;
        }
        if self.conflict_idx >= self.conflicts.len() && !self.conflicts.is_empty() {
            self.conflict_idx = self.conflicts.len() - 1;
        }
        self.rebuild_reader_tokens();
        Ok(())
    }

    fn active_text(&self) -> Option<&TextDocument> {
        let id = self.active_text_id.as_deref()?;
        self.texts.iter().find(|t| t.id == id)
    }

    fn rebuild_reader_tokens(&mut self) {
        self.reader_tokens.clear();
        let Some(doc) = self.active_text() else {
            return;
        };
        let parsed = parse_body_markup(&doc.body_markup);
        let mut cursor = 0usize;
        for token in parsed.tokens {
            match token {
                MarkupToken::Span {
                    surface,
                    annotation_id,
                } => {
                    let len = surface.len();
                    self.reader_tokens.push(ReadableToken {
                        surface,
                        annotation_id: Some(annotation_id),
                        plain_start: cursor,
                        plain_end: cursor + len,
                        selectable: true,
                    });
                    cursor += len;
                }
                MarkupToken::Text { value } => {
                    for seg in segment_plain_text(&value) {
                        self.reader_tokens.push(ReadableToken {
                            surface: seg.text,
                            annotation_id: None,
                            plain_start: cursor + seg.start,
                            plain_end: cursor + seg.end,
                            selectable: seg.is_word_like,
                        });
                    }
                    cursor += value.len();
                }
                MarkupToken::NoteCitation { .. } => {
                    self.reader_tokens.push(ReadableToken {
                        surface: "*".to_string(),
                        annotation_id: None,
                        plain_start: cursor,
                        plain_end: cursor,
                        selectable: false,
                    });
                }
            }
        }
        if self.reader_cursor >= self.reader_tokens.len() {
            self.reader_cursor = 0;
        }
        if !self.reader_tokens.is_empty()
            && !self
                .reader_tokens
                .get(self.reader_cursor)
                .map(|t| t.selectable)
                .unwrap_or(false)
        {
            if let Some(pos) = self.reader_tokens.iter().position(|t| t.selectable) {
                self.reader_cursor = pos;
            }
        }
    }

    fn move_reader_cursor(&mut self, delta: isize) {
        if self.reader_tokens.is_empty() {
            return;
        }
        let len = self.reader_tokens.len() as isize;
        let mut idx = self.reader_cursor as isize;
        for _ in 0..len {
            idx = (idx + delta).rem_euclid(len);
            if self.reader_tokens[idx as usize].selectable {
                self.reader_cursor = idx as usize;
                break;
            }
        }
    }

    fn open_popover_at_cursor(&mut self) {
        let Some(tok) = self.reader_tokens.get(self.reader_cursor).cloned() else {
            return;
        };
        if !tok.selectable {
            return;
        }
        let (lemma, explanation, here, details) = if let Some(doc) = self.active_text() {
            let dict = self.dicts.get(&doc.language);
            if let Some(aid) = &tok.annotation_id {
                let ann = doc.annotations.get(aid);
                let l = ann.and_then(|a| a.lemma.clone()).unwrap_or_default();
                let entry = if l.is_empty() {
                    None
                } else {
                    dict.and_then(|d| d.entries.get(&l))
                        .filter(|e| e.deleted_at.is_none())
                };
                (
                    entry.map(|e| e.headword.clone()).unwrap_or(l),
                    entry.map(|e| e.explanation.clone()).unwrap_or_default(),
                    ann.and_then(|a| a.here.clone()).unwrap_or_default(),
                    entry.and_then(|e| e.details.clone()).unwrap_or_default(),
                )
            } else {
                let key = normalize_headword_key(&tok.surface, &doc.language);
                let entry = dict
                    .and_then(|d| d.entries.get(&key))
                    .filter(|e| e.deleted_at.is_none());
                (
                    entry.map(|e| e.headword.clone()).unwrap_or_default(),
                    entry.map(|e| e.explanation.clone()).unwrap_or_default(),
                    String::new(),
                    entry.and_then(|e| e.details.clone()).unwrap_or_default(),
                )
            }
        } else {
            (String::new(), String::new(), String::new(), String::new())
        };

        self.popover = Some(PopoverState {
            surface: tok.surface,
            annotation_id: tok.annotation_id,
            plain_start: tok.plain_start,
            plain_end: tok.plain_end,
            editing: false, // Read-only by default (DEC-010)
            show_details: false,
            show_lookup: false,
            edit_field: 1,
            edit_lemma: lemma,
            edit_explanation: explanation,
            edit_here: here,
            edit_details: details,
            lookup_results: Vec::new(),
            lookup_idx: 0,
            lookup_error: None,
        });
    }

    fn save_popover(&mut self) -> Result<(), String> {
        let Some(doc) = self.active_text().cloned() else {
            return Ok(());
        };
        let Some(pop) = self.popover.take() else {
            return Ok(());
        };
        let now = now_iso_utc();
        let mut next_doc = doc.clone();
        let aid = match pop.annotation_id {
            Some(id) => id,
            None => {
                let id = next_annotation_id(&next_doc.annotations);
                next_doc.body_markup = wrap_plain_text_range_in_markup(
                    &next_doc.body_markup,
                    pop.plain_start,
                    pop.plain_end,
                    &id,
                )?;
                id
            }
        };
        let lemma_trim = pop.edit_lemma.trim();
        let lemma_key = if lemma_trim.is_empty() {
            None
        } else {
            Some(normalize_headword_key(lemma_trim, &next_doc.language))
        };
        let here_trim = pop.edit_here.trim();
        let created_at = next_doc
            .annotations
            .get(&aid)
            .map(|a| a.created_at.clone())
            .unwrap_or_else(|| now.clone());
        next_doc.annotations.insert(
            aid,
            TextAnnotation {
                lemma: lemma_key.clone(),
                here: if here_trim.is_empty() {
                    None
                } else {
                    Some(here_trim.to_string())
                },
                created_at,
                updated_at: now.clone(),
            },
        );
        next_doc.updated_at = now.clone();
        self.storage.put_text(&next_doc, true)?;

        if let Some(lk) = lemma_key {
            let exp_trim = pop.edit_explanation.trim();
            let det_trim = pop.edit_details.trim();
            let mut dict = self
                .storage
                .get_dictionary(&next_doc.language)?
                .unwrap_or_else(|| create_empty_dictionary_file(&next_doc.language, Some(&now)));
            let prev = dict.entries.get(&lk).cloned();
            let entry = DictionaryEntry {
                headword: prev
                    .as_ref()
                    .map(|e| e.headword.clone())
                    .unwrap_or_else(|| normalize_headword_display(lemma_trim)),
                explanation: if exp_trim.is_empty() {
                    prev.as_ref().map(|e| e.explanation.clone()).unwrap_or_default()
                } else {
                    exp_trim.to_string()
                },
                details: if det_trim.is_empty() {
                    prev.as_ref().and_then(|e| e.details.clone())
                } else {
                    Some(det_trim.to_string())
                },
                created_at: prev
                    .map(|e| e.created_at)
                    .unwrap_or_else(|| now.clone()),
                updated_at: now.clone(),
                deleted_at: None,
            };
            dict.entries.insert(lk, entry);
            dict.updated_at = now;
            self.storage.put_dictionary(&dict, true)?;
        }

        self.status = "Saved annotation.".into();
        self.reload()
    }

    fn handle_key(&mut self, key: KeyCode, mods: KeyModifiers) {
        if mods.contains(KeyModifiers::CONTROL) && key == KeyCode::Char('c') {
            self.should_quit = true;
            return;
        }

        // Handle Popover modal first
        if self.popover.is_some() {
            self.handle_popover_key(key, mods);
            return;
        }

        // Handle dedicated Edit text view
        if self.editing_body.is_some() {
            self.handle_edit_body_key(key, mods);
            return;
        }

        // Global quit / tab switches (when not typing in Import/Settings)
        let typing_tab = matches!(self.tab, Tab::Import | Tab::Settings);
        if !typing_tab {
            match key {
                KeyCode::Char('q') => {
                    self.should_quit = true;
                    return;
                }
                KeyCode::Char('1') => {
                    self.tab = Tab::Texts;
                    return;
                }
                KeyCode::Char('2') => {
                    self.tab = Tab::Dictionary;
                    return;
                }
                KeyCode::Char('3') => {
                    self.tab = Tab::Import;
                    return;
                }
                KeyCode::Char('4') => {
                    self.tab = Tab::Settings;
                    return;
                }
                _ => {}
            }
        } else if key == KeyCode::Esc {
            self.tab = Tab::Texts;
            return;
        }

        match self.tab {
            Tab::Texts => {
                if self.active_text_id.is_some() {
                    self.handle_reader_key(key);
                } else {
                    self.handle_library_key(key);
                }
            }
            Tab::Dictionary => self.handle_dictionary_key(key),
            Tab::Import => self.handle_import_key(key),
            Tab::Settings => self.handle_settings_key(key),
        }
    }

    fn handle_library_key(&mut self, key: KeyCode) {
        match key {
            KeyCode::Down | KeyCode::Char('j') if !self.texts.is_empty() => {
                self.library_idx = (self.library_idx + 1).min(self.texts.len() - 1);
            }
            KeyCode::Up | KeyCode::Char('k') => {
                self.library_idx = self.library_idx.saturating_sub(1);
            }
            KeyCode::Enter => {
                if let Some(doc) = self.texts.get(self.library_idx) {
                    self.active_text_id = Some(doc.id.clone());
                    self.show_highlights = self.settings.show_highlights_by_default;
                    self.reader_cursor = 0;
                    self.rebuild_reader_tokens();
                    self.status = "Reader: [←/→] move, [Enter] open note, [h] highlights, [T] Edit text, [Esc] back".into();
                }
            }
            KeyCode::Char('s') => match load_sample_text(&self.storage) {
                Ok(msg) => {
                    self.status = msg;
                    let _ = self.reload();
                }
                Err(err) => self.status = err,
            },
            KeyCode::Char('x') => {
                if let Some(doc) = self.texts.get(self.library_idx) {
                    let id = doc.id.clone();
                    let _ = self.storage.delete_text(&id, None);
                    self.status = "Deleted text.".into();
                    let _ = self.reload();
                }
            }
            _ => {}
        }
    }

    fn handle_reader_key(&mut self, key: KeyCode) {
        match key {
            KeyCode::Esc => {
                self.active_text_id = None;
                self.popover = None;
                self.status = "Texts library.".into();
            }
            KeyCode::Right | KeyCode::Tab | KeyCode::Char('l') | KeyCode::Char('j') => {
                self.move_reader_cursor(1);
            }
            KeyCode::Left | KeyCode::BackTab | KeyCode::Char('h') if key != KeyCode::Char('h') => {
                self.move_reader_cursor(-1);
            }
            KeyCode::Char('k') => {
                self.move_reader_cursor(-1);
            }
            KeyCode::Char('h') => {
                self.show_highlights = !self.show_highlights;
                self.status = if self.show_highlights {
                    "Highlights: ON".into()
                } else {
                    "Highlights: OFF (pure clean reading)".into()
                };
            }
            KeyCode::Enter => self.open_popover_at_cursor(),
            KeyCode::Char('T') => {
                if let Some(doc) = self.active_text() {
                    self.editing_body = Some(doc.body_markup.clone());
                    self.status = "Edit text mode: [Ctrl+S] save, [Esc] cancel".into();
                }
            }
            _ => {}
        }
    }

    fn handle_edit_body_key(&mut self, key: KeyCode, mods: KeyModifiers) {
        if key == KeyCode::Esc {
            self.editing_body = None;
            self.status = "Cancelled Edit text.".into();
            return;
        }
        if mods.contains(KeyModifiers::CONTROL) && key == KeyCode::Char('s') {
            if let (Some(body), Some(mut doc)) = (self.editing_body.clone(), self.active_text().cloned()) {
                let issues = validate_markup_against_annotations(
                    &body,
                    doc.annotations.keys().map(|s| s.as_str()),
                );
                if issues.iter().any(|i| i.severity == linguae_core::ValidationSeverity::Error) {
                    self.status = format!("Fix markup error: {}", issues[0].message);
                    return;
                }
                doc.body_markup = body;
                doc.updated_at = now_iso_utc();
                let _ = self.storage.put_text(&doc, true);
                self.editing_body = None;
                self.status = "Saved text body.".into();
                let _ = self.reload();
            }
            return;
        }
        if let Some(buf) = self.editing_body.as_mut() {
            match key {
                KeyCode::Backspace => {
                    buf.pop();
                }
                KeyCode::Enter => buf.push('\n'),
                KeyCode::Char(c) => buf.push(c),
                _ => {}
            }
        }
    }

    fn handle_popover_key(&mut self, key: KeyCode, mods: KeyModifiers) {
        let Some(pop) = self.popover.as_mut() else {
            return;
        };

        if pop.show_lookup {
            match key {
                KeyCode::Esc => pop.show_lookup = false,
                KeyCode::Down | KeyCode::Char('j') if !pop.lookup_results.is_empty() => {
                    pop.lookup_idx = (pop.lookup_idx + 1).min(pop.lookup_results.len() - 1);
                }
                KeyCode::Up | KeyCode::Char('k') => {
                    pop.lookup_idx = pop.lookup_idx.saturating_sub(1);
                }
                KeyCode::Enter => {
                    if let Some(res) = pop.lookup_results.get(pop.lookup_idx).cloned() {
                        pop.edit_explanation = res.definition;
                        if pop.edit_lemma.trim().is_empty() {
                            pop.edit_lemma = res.headword;
                        }
                        pop.show_lookup = false;
                        pop.editing = true;
                    }
                }
                _ => {}
            }
            return;
        }

        if pop.editing {
            if key == KeyCode::Esc {
                pop.editing = false;
                return;
            }
            if mods.contains(KeyModifiers::CONTROL) && key == KeyCode::Char('s') {
                if let Err(err) = self.save_popover() {
                    self.status = err;
                }
                return;
            }
            if mods.contains(KeyModifiers::CONTROL) && key == KeyCode::Char('r') {
                if let (Some(aid), Some(mut doc)) = (
                    self.popover.as_ref().and_then(|p| p.annotation_id.clone()),
                    self.active_text().cloned(),
                ) {
                    doc.annotations.remove(&aid);
                    doc.body_markup = remove_annotation_from_markup(&doc.body_markup, &aid);
                    doc.updated_at = now_iso_utc();
                    let _ = self.storage.put_text(&doc, true);
                    self.popover = None;
                    self.status = "Removed annotation link.".into();
                    let _ = self.reload();
                }
                return;
            }
            if let Some(pop) = self.popover.as_mut() {
                match key {
                    KeyCode::Tab => pop.edit_field = (pop.edit_field + 1) % 4,
                    KeyCode::BackTab => pop.edit_field = (pop.edit_field + 3) % 4,
                    KeyCode::Backspace => {
                        let target = match pop.edit_field {
                            0 => &mut pop.edit_lemma,
                            1 => &mut pop.edit_explanation,
                            2 => &mut pop.edit_here,
                            _ => &mut pop.edit_details,
                        };
                        target.pop();
                    }
                    KeyCode::Char(c) => {
                        let target = match pop.edit_field {
                            0 => &mut pop.edit_lemma,
                            1 => &mut pop.edit_explanation,
                            2 => &mut pop.edit_here,
                            _ => &mut pop.edit_details,
                        };
                        target.push(c);
                    }
                    _ => {}
                }
            }
            return;
        }

        // Read-only Popover shortcuts (DEC-010)
        match key {
            KeyCode::Esc => self.popover = None,
            KeyCode::Char('d') => pop.show_details = !pop.show_details,
            KeyCode::Char('e') => {
                pop.editing = true;
                self.status = "Edit mode: [Tab] field, [Ctrl+S] save, [Ctrl+R] remove, [Esc] cancel".into();
            }
            KeyCode::Char('a') => {
                if pop.annotation_id.is_none() && !pop.edit_lemma.trim().is_empty() {
                    if let Err(err) = self.save_popover() {
                        self.status = err;
                    }
                }
            }
            KeyCode::Char('i') => {
                let term = if !pop.edit_lemma.trim().is_empty() {
                    pop.edit_lemma.clone()
                } else {
                    pop.surface.clone()
                };
                let lang = self
                    .active_text()
                    .map(|t| t.language.clone())
                    .unwrap_or_else(|| "de".into());
                let (results, errors) = lookup_all_providers(&self.storage, &term, &lang);
                if let Some(pop) = self.popover.as_mut() {
                    pop.lookup_results = results;
                    pop.lookup_idx = 0;
                    pop.lookup_error = if errors.is_empty() {
                        None
                    } else {
                        Some(errors.join("; "))
                    };
                    pop.show_lookup = true;
                }
            }
            _ => {}
        }
    }

    fn handle_dictionary_key(&mut self, key: KeyCode) {
        match key {
            KeyCode::Char('c') => self.dict_conflicts_tab = !self.dict_conflicts_tab,
            KeyCode::Char(']') => {
                let langs: Vec<String> = self.dicts.keys().cloned().collect();
                if !langs.is_empty() {
                    let pos = langs.iter().position(|l| l == &self.dict_lang).unwrap_or(0);
                    self.dict_lang = langs[(pos + 1) % langs.len()].clone();
                    self.dict_idx = 0;
                }
            }
            KeyCode::Down | KeyCode::Char('j') => {
                if self.dict_conflicts_tab && !self.conflicts.is_empty() {
                    self.conflict_idx = (self.conflict_idx + 1).min(self.conflicts.len() - 1);
                } else {
                    let count = self
                        .dicts
                        .get(&self.dict_lang)
                        .map(|d| d.entries.values().filter(|e| e.deleted_at.is_none()).count())
                        .unwrap_or(0);
                    if count > 0 {
                        self.dict_idx = (self.dict_idx + 1).min(count - 1);
                    }
                }
            }
            KeyCode::Up | KeyCode::Char('k') => {
                if self.dict_conflicts_tab {
                    self.conflict_idx = self.conflict_idx.saturating_sub(1);
                } else {
                    self.dict_idx = self.dict_idx.saturating_sub(1);
                }
            }
            KeyCode::Char('K') if self.dict_conflicts_tab => {
                self.resolve_selected_conflict(ConflictResolution::KeepCurrent);
            }
            KeyCode::Char('U') if self.dict_conflicts_tab => {
                self.resolve_selected_conflict(ConflictResolution::UseIncoming);
            }
            _ => {}
        }
    }

    fn resolve_selected_conflict(&mut self, resolution: ConflictResolution) {
        let Some(target) = self.conflicts.get(self.conflict_idx).cloned() else {
            return;
        };
        let is_incoming = matches!(resolution, ConflictResolution::UseIncoming);
        let dict = self
            .storage
            .get_dictionary(&target.language)
            .ok()
            .flatten()
            .unwrap_or_else(|| create_empty_dictionary_file(&target.language, None));
        let (next_dict, remaining) =
            resolve_local_conflict(&dict, &self.conflicts, &target.id, resolution, None);
        if is_incoming {
            let _ = self.storage.put_dictionary(&next_dict, true);
        }
        let _ = self.storage.replace_conflicts(&remaining);
        self.status = "Conflict resolved.".into();
        let _ = self.reload();
    }

    fn handle_import_key(&mut self, key: KeyCode) {
        match key {
            KeyCode::Backspace => {
                self.import_path.pop();
            }
            KeyCode::Enter => {
                let path = PathBuf::from(self.import_path.trim());
                match import_file(&self.storage, &path, ImportKind::Auto) {
                    Ok(msg) => {
                        self.status = msg;
                        self.import_path.clear();
                        let _ = self.reload();
                    }
                    Err(err) => self.status = err,
                }
            }
            KeyCode::Char(c) => self.import_path.push(c),
            _ => {}
        }
    }

    fn handle_settings_key(&mut self, key: KeyCode) {
        match key {
            KeyCode::Tab => self.settings_field = (self.settings_field + 1) % 4,
            KeyCode::Enter => {
                let _ = self.storage.put_settings(&self.settings);
                let _ = self.storage.set_webdav_password(&self.webdav_password);
                match WebDavClient::new(
                    &self.settings.webdav_url,
                    &self.settings.webdav_root,
                    &self.settings.stardict_folder,
                    &self.settings.webdav_username,
                    &self.webdav_password,
                )
                .and_then(|client| run_sync(&self.storage, &client))
                {
                    Ok(rep) => {
                        self.status = format!(
                            "Synced: Texts ↓{} ↑{} | Dicts ↓{} ↑{} ({} merged)",
                            rep.texts_pulled,
                            rep.texts_pushed,
                            rep.dictionaries_pulled,
                            rep.dictionaries_pushed,
                            rep.dictionaries_merged
                        );
                        let _ = self.reload();
                    }
                    Err(err) => self.status = format!("Sync failed: {err}"),
                }
            }
            KeyCode::Backspace => {
                let target = match self.settings_field {
                    0 => &mut self.settings.webdav_url,
                    1 => &mut self.settings.webdav_root,
                    2 => &mut self.settings.webdav_username,
                    _ => &mut self.webdav_password,
                };
                target.pop();
            }
            KeyCode::Char(c) => {
                let target = match self.settings_field {
                    0 => &mut self.settings.webdav_url,
                    1 => &mut self.settings.webdav_root,
                    2 => &mut self.settings.webdav_username,
                    _ => &mut self.webdav_password,
                };
                target.push(c);
            }
            _ => {}
        }
    }

    fn draw(&self, f: &mut Frame) {
        let chunks = Layout::default()
            .direction(Direction::Vertical)
            .constraints([
                Constraint::Length(3),
                Constraint::Min(10),
                Constraint::Length(1),
            ])
            .split(f.area());

        let dict_label = if self.conflicts.is_empty() {
            "2 Personal Dictionary".to_string()
        } else {
            format!("2 Personal Dictionary ({})", self.conflicts.len())
        };
        let titles = vec!["1 Texts", &dict_label, "3 Import", "4 Settings"];
        let active_tab = match self.tab {
            Tab::Texts => 0,
            Tab::Dictionary => 1,
            Tab::Import => 2,
            Tab::Settings => 3,
        };
        let tabs = Tabs::new(titles)
            .block(Block::default().borders(Borders::ALL).title(" Linguae "))
            .select(active_tab)
            .highlight_style(Style::default().fg(Color::Green).add_modifier(Modifier::BOLD));
        f.render_widget(tabs, chunks[0]);

        match self.tab {
            Tab::Texts => {
                if let Some(body) = &self.editing_body {
                    let p = Paragraph::new(body.as_str())
                        .wrap(Wrap { trim: false })
                        .block(
                            Block::default()
                                .borders(Borders::ALL)
                                .title(format!(" {LABEL_EDIT_TEXT} — [Ctrl+S] save, [Esc] cancel ")),
                        );
                    f.render_widget(p, chunks[1]);
                } else if let Some(doc) = self.active_text() {
                    self.draw_reader(f, chunks[1], doc);
                } else {
                    self.draw_library(f, chunks[1]);
                }
            }
            Tab::Dictionary => self.draw_dictionary(f, chunks[1]),
            Tab::Import => {
                let text = format!(
                    "Path to .linguae.md or .linguae-dict.yaml / .json:\n\n> {}_\n\nPress [Enter] to import, [Esc] to return.\nMissing entries are added automatically; differing {LABEL_EXPLANATION} values are kept as local-only conflicts.",
                    self.import_path
                );
                let p = Paragraph::new(text)
                    .wrap(Wrap { trim: false })
                    .block(Block::default().borders(Borders::ALL).title(" Import "));
                f.render_widget(p, chunks[1]);
            }
            Tab::Settings => {
                let masked_pw = "*".repeat(self.webdav_password.len());
                let row = |idx: usize, label: &str, val: &str| {
                    let marker = if self.settings_field == idx { ">" } else { " " };
                    format!("{marker} {label}: {val}")
                };
                let body = format!(
                    "{}\n{}\n{}\n{}\n\n[Tab] next field   [Enter] save & sync now   [Esc] back\n\nNote: Unresolved import conflicts and credentials stay local-only and are never synced.",
                    row(0, "WebDAV URL", &self.settings.webdav_url),
                    row(1, "Root folder", &self.settings.webdav_root),
                    row(2, "Username", &self.settings.webdav_username),
                    row(3, "Password", &masked_pw),
                );
                let p = Paragraph::new(body)
                    .wrap(Wrap { trim: false })
                    .block(Block::default().borders(Borders::ALL).title(" Settings "));
                f.render_widget(p, chunks[1]);
            }
        }

        let status = Paragraph::new(self.status.as_str())
            .style(Style::default().fg(Color::DarkGray));
        f.render_widget(status, chunks[2]);

        if let Some(pop) = &self.popover {
            self.draw_popover(f, pop);
        }
    }

    fn draw_library(&self, f: &mut Frame, area: Rect) {
        let items: Vec<ListItem> = self
            .texts
            .iter()
            .map(|t| {
                ListItem::new(format!(
                    "[{}] {}  ({} notes)",
                    t.language,
                    t.title,
                    t.annotations.len()
                ))
            })
            .collect();
        let mut state = ListState::default();
        if !self.texts.is_empty() {
            state.select(Some(self.library_idx));
        }
        let title = if self.texts.is_empty() {
            " Texts (empty — press [s] to load sample German text, [3] Import, [q] quit) "
        } else {
            " Texts ([Enter] read, [s] load sample, [x] delete, [q] quit) "
        };
        let list = List::new(items)
            .block(Block::default().borders(Borders::ALL).title(title))
            .highlight_style(Style::default().add_modifier(Modifier::REVERSED));
        f.render_stateful_widget(list, area, &mut state);
    }

    fn draw_reader(&self, f: &mut Frame, area: Rect, doc: &TextDocument) {
        let mut spans: Vec<Span> = Vec::new();
        for (i, tok) in self.reader_tokens.iter().enumerate() {
            let is_cursor = i == self.reader_cursor;
            let style = if is_cursor {
                Style::default().add_modifier(Modifier::REVERSED)
            } else if self.show_highlights && tok.annotation_id.is_some() {
                Style::default().fg(Color::Black).bg(Color::Yellow)
            } else {
                // Pure clean reading (DEC-009)
                Style::default()
            };
            spans.push(Span::styled(tok.surface.as_str(), style));
        }
        let title = format!(
            " {} ({}) — [←/→] move, [Enter] note, [h] highlights:{}, [T] {LABEL_EDIT_TEXT} ",
            doc.title,
            doc.language,
            if self.show_highlights { "ON" } else { "OFF" }
        );
        let p = Paragraph::new(Line::from(spans))
            .wrap(Wrap { trim: false })
            .block(Block::default().borders(Borders::ALL).title(title));
        f.render_widget(p, area);
    }

    fn draw_dictionary(&self, f: &mut Frame, area: Rect) {
        if self.dict_conflicts_tab {
            let items: Vec<ListItem> = self
                .conflicts
                .iter()
                .map(|c| {
                    ListItem::new(format!(
                        "{} ({}) — Current: \"{}\" | Incoming: \"{}\"",
                        c.display_headword,
                        c.language,
                        c.existing_explanation,
                        c.incoming_explanation
                    ))
                })
                .collect();
            let mut state = ListState::default();
            if !self.conflicts.is_empty() {
                state.select(Some(self.conflict_idx));
            }
            let list = List::new(items)
                .block(Block::default().borders(Borders::ALL).title(
                    " Conflicts (local-only, never synced to WebDAV) — [K] Keep current, [U] Use incoming, [c] Entries ",
                ))
                .highlight_style(Style::default().add_modifier(Modifier::REVERSED));
            f.render_stateful_widget(list, area, &mut state);
            return;
        }

        let cols = Layout::default()
            .direction(Direction::Horizontal)
            .constraints([Constraint::Percentage(40), Constraint::Percentage(60)])
            .split(area);

        let entries: Vec<&DictionaryEntry> = self
            .dicts
            .get(&self.dict_lang)
            .map(|d| d.entries.values().filter(|e| e.deleted_at.is_none()).collect())
            .unwrap_or_default();

        let items: Vec<ListItem> = entries
            .iter()
            .map(|e| ListItem::new(format!("{} — {}", e.headword, e.explanation)))
            .collect();
        let mut state = ListState::default();
        let sel = self.dict_idx.min(entries.len().saturating_sub(1));
        if !entries.is_empty() {
            state.select(Some(sel));
        }
        let list = List::new(items)
            .block(Block::default().borders(Borders::ALL).title(format!(
                " Personal Dictionary ({}) — []] lang, [c] Conflicts({}) ",
                self.dict_lang,
                self.conflicts.len()
            )))
            .highlight_style(Style::default().add_modifier(Modifier::REVERSED));
        f.render_stateful_widget(list, cols[0], &mut state);

        // Personal Dictionary displays Explanation AND Details directly (DEC-010)
        let detail_text = if let Some(entry) = entries.get(sel) {
            format!(
                "{}\n\n{LABEL_EXPLANATION}:\n{}\n\n{LABEL_DETAILS}:\n{}",
                entry.headword,
                entry.explanation,
                entry.details.as_deref().unwrap_or("(none)")
            )
        } else {
            "No entries in this language yet.".to_string()
        };
        let detail = Paragraph::new(detail_text)
            .wrap(Wrap { trim: false })
            .block(Block::default().borders(Borders::ALL).title(" Entry "));
        f.render_widget(detail, cols[1]);
    }

    fn draw_popover(&self, f: &mut Frame, pop: &PopoverState) {
        let area = centered_rect(72, 65, f.area());
        f.render_widget(Clear, area);

        if pop.show_lookup {
            let mut items: Vec<ListItem> = pop
                .lookup_results
                .iter()
                .map(|r| ListItem::new(format!("[{}] {}: {}", r.provider_name, r.headword, r.definition)))
                .collect();
            if items.is_empty() {
                let msg = pop
                    .lookup_error
                    .as_deref()
                    .unwrap_or("No entries found.");
                items.push(ListItem::new(msg.to_string()));
            }
            let mut state = ListState::default();
            if !pop.lookup_results.is_empty() {
                state.select(Some(pop.lookup_idx));
            }
            let list = List::new(items)
                .block(
                    Block::default()
                        .borders(Borders::ALL)
                        .title(format!(" {LABEL_IMPORT_FROM} ([Enter] insert, [Esc] close) ")),
                )
                .highlight_style(Style::default().add_modifier(Modifier::REVERSED));
            f.render_stateful_widget(list, area, &mut state);
            return;
        }

        let content = if pop.editing {
            let row = |idx: usize, label: &str, val: &str| {
                let mark = if pop.edit_field == idx { ">" } else { " " };
                format!("{mark} {label}: {val}")
            };
            format!(
                "{}\n{}\n{}\n{}\n\n[Tab] field  [Ctrl+S] save  [Ctrl+R] remove  [Esc] cancel",
                row(0, "Headword", &pop.edit_lemma),
                row(1, LABEL_EXPLANATION, &pop.edit_explanation),
                row(2, LABEL_HERE, &pop.edit_here),
                row(3, LABEL_DETAILS, &pop.edit_details),
            )
        } else {
            let mut lines = Vec::new();
            lines.push(format!("{LABEL_EXPLANATION}:\n{}", if pop.edit_explanation.is_empty() { "(none)" } else { &pop.edit_explanation }));
            if !pop.edit_here.is_empty() {
                lines.push(format!("{LABEL_HERE}\n{}", pop.edit_here));
            }
            if pop.show_details {
                lines.push(format!("{LABEL_DETAILS}:\n{}", if pop.edit_details.is_empty() { "(none)" } else { &pop.edit_details }));
            } else {
                lines.push(format!("[d] {LABEL_DETAILS}"));
            }
            if pop.annotation_id.is_some() {
                lines.push(format!("\n[e] {LABEL_EDIT}   [i] {LABEL_IMPORT_FROM}   [Esc] close"));
            } else {
                let attach = if !pop.edit_lemma.is_empty() {
                    "[a] Attach   "
                } else {
                    ""
                };
                lines.push(format!("\n{attach}[e] Add Note   [i] {LABEL_IMPORT_FROM}   [Esc] Close"));
            }
            lines.join("\n\n")
        };

        let title = if pop.edit_lemma.is_empty() || pop.edit_lemma == pop.surface {
            format!(" {} ", pop.surface)
        } else {
            format!(" {} → {} ", pop.surface, pop.edit_lemma)
        };
        let p = Paragraph::new(content)
            .wrap(Wrap { trim: false })
            .block(Block::default().borders(Borders::ALL).title(title));
        f.render_widget(p, area);
    }
}

fn centered_rect(percent_x: u16, percent_y: u16, r: Rect) -> Rect {
    let vert = Layout::default()
        .direction(Direction::Vertical)
        .constraints([
            Constraint::Percentage((100 - percent_y) / 2),
            Constraint::Percentage(percent_y),
            Constraint::Percentage((100 - percent_y) / 2),
        ])
        .split(r);
    Layout::default()
        .direction(Direction::Horizontal)
        .constraints([
            Constraint::Percentage((100 - percent_x) / 2),
            Constraint::Percentage(percent_x),
            Constraint::Percentage((100 - percent_x) / 2),
        ])
        .split(vert[1])[1]
}

pub fn run_tui(storage: LocalFileStorage) -> Result<(), String> {
    enable_raw_mode().map_err(|e| e.to_string())?;
    let mut stdout = io::stdout();
    execute!(stdout, EnterAlternateScreen, EnableMouseCapture).map_err(|e| e.to_string())?;
    let backend = CrosstermBackend::new(stdout);
    let mut terminal = Terminal::new(backend).map_err(|e| e.to_string())?;

    let mut app = App::new(storage)?;
    let res: Result<(), String> = loop {
        if let Err(err) = terminal.draw(|f| app.draw(f)) {
            break Err(err.to_string());
        }
        if app.should_quit {
            break Ok(());
        }
        match event::read() {
            Ok(Event::Key(key)) => app.handle_key(key.code, key.modifiers),
            Ok(Event::Mouse(_)) => {}
            Ok(_) => {}
            Err(err) => break Err(err.to_string()),
        }
    };

    let _ = disable_raw_mode();
    let _ = execute!(terminal.backend_mut(), LeaveAlternateScreen, DisableMouseCapture);
    let _ = terminal.show_cursor();
    res
}
