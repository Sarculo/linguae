use clap::{Parser, Subcommand, ValueEnum};
use linguae_core::{
    apply_dictionary_import, check_for_update, create_empty_dictionary_file,
    download_release_asset, lookup_all_providers, normalize_headword_display,
    normalize_headword_key, normalize_language_code, now_iso_utc, parse_annotated_text_file,
    parse_dictionary_batch_file, parse_notes_batch_file, resolve_local_conflict, run_sync,
    self_replace_tui_binary, AppKind, ConflictResolution, DictionaryEntry, LocalFileStorage,
    NoteItem, WebDavClient, APP_VERSION, SAMPLE_GERMAN_LINGUAE_MD,
};
use std::fs;
use std::path::PathBuf;

#[derive(Parser, Debug)]
#[command(
    name = "linguae",
    version,
    about = "Standalone desktop TUI & CLI for the Linguae language-learning notebook (no browser or WebView)"
)]
pub struct Cli {
    /// Custom local data directory (overrides OS app data folder)
    #[arg(long, global = true)]
    pub data_dir: Option<PathBuf>,

    #[command(subcommand)]
    pub command: Option<Command>,
}

#[derive(Subcommand, Debug)]
pub enum Command {
    /// Launch the interactive terminal UI (same as running `linguae` with no command)
    Tui,
    /// Import an AI-authored .linguae.md text or .linguae-dict.yaml/.json batch
    Import {
        file: PathBuf,
        #[arg(long, value_enum, default_value_t = ImportKind::Auto)]
        kind: ImportKind,
    },
    /// Sync Texts and Personal Dictionaries with the configured WebDAV server
    Sync,
    /// Check for or install updates from GitHub Releases
    Update {
        /// Only check if a newer version is available without installing
        #[arg(long)]
        check: bool,
    },
    /// Manage annotated texts
    Texts {
        #[command(subcommand)]
        action: TextsCommand,
    },
    /// Manage language-scoped Personal Dictionaries
    Dict {
        #[command(subcommand)]
        action: DictCommand,
    },
    /// View and resolve local-only import conflicts (never synced to WebDAV)
    Conflicts {
        #[command(subcommand)]
        action: ConflictsCommand,
    },
    /// View or configure local settings and WebDAV credentials
    Config {
        #[command(subcommand)]
        action: ConfigCommand,
    },
}

#[derive(ValueEnum, Clone, Copy, Debug)]
pub enum ImportKind {
    Auto,
    Text,
    Dict,
    Notes,
}

#[derive(Subcommand, Debug)]
pub enum TextsCommand {
    List,
    Show { id: String },
    LoadSample,
}

#[derive(Subcommand, Debug)]
pub enum DictCommand {
    List {
        language: String,
    },
    Lookup {
        language: String,
        term: String,
    },
    Add {
        language: String,
        headword: String,
        explanation: String,
        #[arg(long)]
        details: Option<String>,
    },
}

#[derive(Subcommand, Debug)]
pub enum ConflictsCommand {
    List,
    Resolve {
        id: String,
        #[arg(long, value_enum)]
        action: ResolveAction,
    },
}

#[derive(ValueEnum, Clone, Copy, Debug)]
pub enum ResolveAction {
    Keep,
    Incoming,
}

#[derive(Subcommand, Debug)]
pub enum ConfigCommand {
    Show,
    SetWebdav {
        #[arg(long)]
        url: String,
        #[arg(long)]
        root: Option<String>,
        #[arg(long)]
        stardict_folder: Option<String>,
        #[arg(long)]
        username: Option<String>,
        #[arg(long)]
        password: Option<String>,
    },
    /// Save an optional read-only GitHub token for private-repo self-updates (local-only)
    SetGithubToken {
        #[arg(long)]
        token: String,
    },
}

pub fn import_file(
    storage: &LocalFileStorage,
    path: &PathBuf,
    kind: ImportKind,
) -> Result<String, String> {
    let raw = fs::read_to_string(path).map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
    let source_label = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("import")
        .to_string();

    let effective_kind = match kind {
        ImportKind::Text => ImportKind::Text,
        ImportKind::Dict => ImportKind::Dict,
        ImportKind::Notes => ImportKind::Notes,
        ImportKind::Auto => {
            let lower = source_label.to_lowercase();
            if lower.contains("linguae-notes")
                || ((lower.ends_with(".yaml") || lower.ends_with(".yml") || lower.ends_with(".json"))
                    && raw.contains("\"notes\"")
                    && !raw.contains("\"entries\""))
                || ((lower.ends_with(".yaml") || lower.ends_with(".yml"))
                    && raw.lines().any(|l| l.trim_start().starts_with("notes:"))
                    && !raw.lines().any(|l| l.trim_start().starts_with("entries:")))
            {
                ImportKind::Notes
            } else if lower.ends_with(".yaml") || lower.ends_with(".yml") || lower.ends_with(".json") {
                ImportKind::Dict
            } else {
                ImportKind::Text
            }
        }
    };

    match effective_kind {
        ImportKind::Text | ImportKind::Auto => {
            let parsed = parse_annotated_text_file(&raw, None, None);
            if !parsed.ok || parsed.document.is_none() {
                let errs = parsed
                    .issues
                    .iter()
                    .map(|i| format!("[{:?}] {}", i.severity, i.message))
                    .collect::<Vec<_>>()
                    .join("\n");
                return Err(format!("Text import failed:\n{errs}"));
            }
            let mut doc = parsed.document.unwrap();
            let now = now_iso_utc();
            let existing = storage
                .get_dictionary(&doc.language)?
                .unwrap_or_else(|| create_empty_dictionary_file(&doc.language, Some(&now)));
            let merged = apply_dictionary_import(
                &existing,
                &parsed.proposed_dictionary_entries,
                &source_label,
                Some(&now),
            );
            let mut notes_added = 0usize;
            if !parsed.proposed_notes.is_empty() {
                let mut existing_notes = storage.list_notes(false)?;
                for pn in &parsed.proposed_notes {
                    let existing_match = existing_notes.iter().find(|n| {
                        n.header.trim().eq_ignore_ascii_case(pn.header.trim())
                            && n.content.trim() == pn.content.trim()
                    });
                    let note_id = if let Some(found) = existing_match {
                        found.id.clone()
                    } else {
                        let new_note = NoteItem {
                            schema_version: 1,
                            id: uuid::Uuid::new_v4().to_string(),
                            header: pn.header.clone(),
                            content: pn.content.clone(),
                            created_at: now.clone(),
                            updated_at: now.clone(),
                            deleted_at: None,
                        };
                        storage.put_note(&new_note, true)?;
                        let nid = new_note.id.clone();
                        existing_notes.push(new_note);
                        notes_added += 1;
                        nid
                    };
                    if let Some(cit) = doc.note_citations.get_mut(&pn.citation_id) {
                        cit.note_id = Some(note_id);
                    }
                }
            }
            storage.put_text(&doc, true)?;
            if merged.summary.added > 0 || merged.summary.details_filled > 0 {
                storage.put_dictionary(&merged.dictionary, true)?;
            }
            if !merged.new_conflicts.is_empty() {
                storage.add_conflicts(&merged.new_conflicts)?;
            }
            Ok(format!(
                "Imported text \"{}\" ({}) [id={}]. Dictionary: +{} added, {} details filled, {} unchanged, {} local-only conflicts. Notes: +{} added.",
                doc.title,
                doc.language,
                doc.id,
                merged.summary.added,
                merged.summary.details_filled,
                merged.summary.unchanged,
                merged.summary.conflicts,
                notes_added
            ))
        }
        ImportKind::Notes => {
            let parsed = parse_notes_batch_file(&raw, "auto");
            if !parsed.ok {
                let errs = parsed
                    .issues
                    .iter()
                    .map(|i| format!("[{:?}] {}", i.severity, i.message))
                    .collect::<Vec<_>>()
                    .join("\n");
                return Err(format!("Notes batch import failed:\n{errs}"));
            }
            let now = now_iso_utc();
            let mut existing_notes = storage.list_notes(false)?;
            let mut added = 0usize;
            let mut unchanged = 0usize;
            for pn in &parsed.notes {
                let exists = existing_notes.iter().any(|n| {
                    n.header.trim().eq_ignore_ascii_case(pn.header.trim())
                        && n.content.trim() == pn.content.trim()
                });
                if exists {
                    unchanged += 1;
                    continue;
                }
                let new_note = NoteItem {
                    schema_version: 1,
                    id: uuid::Uuid::new_v4().to_string(),
                    header: pn.header.clone(),
                    content: pn.content.clone(),
                    created_at: now.clone(),
                    updated_at: now.clone(),
                    deleted_at: None,
                };
                storage.put_note(&new_note, true)?;
                existing_notes.push(new_note);
                added += 1;
            }
            Ok(format!(
                "Imported notes batch: +{added} added, {unchanged} unchanged."
            ))
        }
        ImportKind::Dict => {
            let parsed = parse_dictionary_batch_file(&raw, "auto");
            if !parsed.ok || parsed.language.is_none() {
                let errs = parsed
                    .issues
                    .iter()
                    .map(|i| format!("[{:?}] {}", i.severity, i.message))
                    .collect::<Vec<_>>()
                    .join("\n");
                return Err(format!("Dictionary batch import failed:\n{errs}"));
            }
            let lang = parsed.language.unwrap();
            let now = now_iso_utc();
            let existing = storage
                .get_dictionary(&lang)?
                .unwrap_or_else(|| create_empty_dictionary_file(&lang, Some(&now)));
            let merged =
                apply_dictionary_import(&existing, &parsed.entries, &source_label, Some(&now));
            if merged.summary.added > 0 || merged.summary.details_filled > 0 {
                storage.put_dictionary(&merged.dictionary, true)?;
            }
            if !merged.new_conflicts.is_empty() {
                storage.add_conflicts(&merged.new_conflicts)?;
            }
            Ok(format!(
                "Imported dictionary batch ({lang}): +{} added, {} details filled, {} unchanged, {} local-only conflicts.",
                merged.summary.added,
                merged.summary.details_filled,
                merged.summary.unchanged,
                merged.summary.conflicts
            ))
        }
    }
}

pub fn load_sample_text(storage: &LocalFileStorage) -> Result<String, String> {
    let parsed = parse_annotated_text_file(SAMPLE_GERMAN_LINGUAE_MD, None, None);
    let doc = parsed.document.ok_or("Failed to parse built-in sample text")?;
    let now = now_iso_utc();
    let existing = storage
        .get_dictionary(&doc.language)?
        .unwrap_or_else(|| create_empty_dictionary_file(&doc.language, Some(&now)));
    let merged = apply_dictionary_import(
        &existing,
        &parsed.proposed_dictionary_entries,
        "sample-der-spaziergang.linguae.md",
        Some(&now),
    );
    storage.put_text(&doc, true)?;
    if merged.summary.added > 0 || merged.summary.details_filled > 0 {
        storage.put_dictionary(&merged.dictionary, true)?;
    }
    if !merged.new_conflicts.is_empty() {
        storage.add_conflicts(&merged.new_conflicts)?;
    }
    Ok(format!(
        "Loaded sample text \"{}\" ({}) [id={}]. Added {} dictionary entries.",
        doc.title, doc.language, doc.id, merged.summary.added
    ))
}

pub fn execute_cli(storage: &LocalFileStorage, command: Command) -> Result<String, String> {
    match command {
        Command::Tui => Err("TUI must be launched from main()".to_string()),
        Command::Import { file, kind } => import_file(storage, &file, kind),
        Command::Sync => {
            let cfg = storage.get_settings()?;
            let pwd = storage.get_webdav_password()?;
            let client = WebDavClient::new(
                &cfg.webdav_url,
                &cfg.webdav_root,
                &cfg.stardict_folder,
                &cfg.webdav_username,
                &pwd,
            )?;
            let report = run_sync(storage, &client)?;
            let mut out = format!(
                "Synced at {}: Texts down={} up={} conflictCopies={} | Dicts down={} up={} merged={}",
                report.synced_at,
                report.texts_pulled,
                report.texts_pushed,
                report.text_conflict_copies,
                report.dictionaries_pulled,
                report.dictionaries_pushed,
                report.dictionaries_merged
            );
            if !report.errors.is_empty() {
                out.push_str(&format!("\nErrors:\n- {}", report.errors.join("\n- ")));
            }
            Ok(out)
        }
        Command::Update { check } => {
            let cfg = storage.get_settings()?;
            let token = storage.get_github_token()?;
            let info = check_for_update(&cfg.update_repo, APP_VERSION, AppKind::StandaloneTui, &token)?;
            if !info.update_available {
                return Ok(format!(
                    "Linguae v{} is already up to date (latest: v{}).",
                    info.current_version, info.latest_version
                ));
            }
            if check {
                return Ok(format!(
                    "Update available: v{} → v{}\nRelease: {}\nRun `linguae update` to download and install.",
                    info.current_version, info.latest_version, info.html_url
                ));
            }
            let tmp_dir = std::env::temp_dir().join("linguae-update");
            let (downloaded, verified) = download_release_asset(&info, &token, &tmp_dir)?;
            let replace_msg = self_replace_tui_binary(&downloaded)?;
            let _ = fs::remove_file(&downloaded);
            Ok(format!(
                "Updated v{} → v{} (SHA-256 verified: {}).\n{replace_msg}",
                info.current_version,
                info.latest_version,
                if verified { "yes" } else { "unavailable" }
            ))
        }
        Command::Texts { action } => match action {
            TextsCommand::List => {
                let texts = storage.list_texts(false)?;
                if texts.is_empty() {
                    return Ok("No texts yet. Try `linguae texts load-sample`.".to_string());
                }
                let lines: Vec<String> = texts
                    .iter()
                    .map(|t| {
                        format!(
                            "[{}] ({}) {} — {} notes",
                            t.id,
                            t.language,
                            t.title,
                            t.annotations.len()
                        )
                    })
                    .collect();
                Ok(lines.join("\n"))
            }
            TextsCommand::Show { id } => {
                let doc = storage
                    .get_text(&id)?
                    .ok_or_else(|| format!("Text \"{id}\" not found."))?;
                let mut out = format!("{} ({})\n{}\n", doc.title, doc.language, doc.body_markup);
                if !doc.annotations.is_empty() {
                    out.push_str("\nNotes:\n");
                    let dict = storage.get_dictionary(&doc.language)?;
                    for (aid, ann) in &doc.annotations {
                        let exp = ann
                            .lemma
                            .as_ref()
                            .and_then(|l| dict.as_ref().and_then(|d| d.entries.get(l)))
                            .filter(|e| e.deleted_at.is_none())
                            .map(|e| e.explanation.as_str())
                            .unwrap_or("");
                        out.push_str(&format!("  [{aid}]"));
                        if let Some(l) = &ann.lemma {
                            out.push_str(&format!(" {l}"));
                        }
                        if !exp.is_empty() {
                            out.push_str(&format!(" | Explanation: {exp}"));
                        }
                        if let Some(h) = &ann.here {
                            out.push_str(&format!(" | Here: {h}"));
                        }
                        out.push('\n');
                    }
                }
                Ok(out)
            }
            TextsCommand::LoadSample => load_sample_text(storage),
        },
        Command::Dict { action } => match action {
            DictCommand::List { language } => {
                let lang = normalize_language_code(&language);
                let Some(dict) = storage.get_dictionary(&lang)? else {
                    return Ok(format!("No Personal Dictionary entries for \"{lang}\"."));
                };
                let mut lines = Vec::new();
                for entry in dict.entries.values().filter(|e| e.deleted_at.is_none()) {
                    lines.push(format!("{} — Explanation: {}", entry.headword, entry.explanation));
                    if let Some(details) = &entry.details {
                        lines.push(format!("  Details: {details}"));
                    }
                }
                if lines.is_empty() {
                    Ok(format!("No active Personal Dictionary entries for \"{lang}\"."))
                } else {
                    Ok(lines.join("\n"))
                }
            }
            DictCommand::Lookup { language, term } => {
                let (results, errors) = lookup_all_providers(storage, &term, &language);
                let mut lines = Vec::new();
                for r in results {
                    let pos = r
                        .part_of_speech
                        .as_deref()
                        .map(|p| format!(" ({p})"))
                        .unwrap_or_default();
                    lines.push(format!("[{}{pos}] {}: {}", r.provider_name, r.headword, r.definition));
                }
                for e in errors {
                    lines.push(format!("[ERROR] {e}"));
                }
                if lines.is_empty() {
                    Ok(format!("No entries found for \"{term}\" ({language})."))
                } else {
                    Ok(lines.join("\n"))
                }
            }
            DictCommand::Add {
                language,
                headword,
                explanation,
                details,
            } => {
                let lang = normalize_language_code(&language);
                let now = now_iso_utc();
                let mut dict = storage
                    .get_dictionary(&lang)?
                    .unwrap_or_else(|| create_empty_dictionary_file(&lang, Some(&now)));
                let display = normalize_headword_display(&headword);
                let key = normalize_headword_key(&display, &lang);
                let created_at = dict
                    .entries
                    .get(&key)
                    .map(|e| e.created_at.clone())
                    .unwrap_or_else(|| now.clone());
                dict.entries.insert(
                    key,
                    DictionaryEntry {
                        headword: display.clone(),
                        explanation: explanation.trim().to_string(),
                        details: details
                            .map(|s| s.trim().to_string())
                            .filter(|s| !s.is_empty()),
                        created_at,
                        updated_at: now.clone(),
                        deleted_at: None,
                    },
                );
                dict.updated_at = now;
                storage.put_dictionary(&dict, true)?;
                Ok(format!("Saved \"{display}\" in Personal Dictionary ({lang})."))
            }
        },
        Command::Conflicts { action } => match action {
            ConflictsCommand::List => {
                let conflicts = storage.list_conflicts()?;
                if conflicts.is_empty() {
                    return Ok("No unresolved local-only import conflicts.".to_string());
                }
                let lines: Vec<String> = conflicts
                    .iter()
                    .map(|c| {
                        format!(
                            "[{}] {} ({}) — Current Explanation: \"{}\" | Incoming Explanation: \"{}\" (source: {}, local only)",
                            c.id,
                            c.display_headword,
                            c.language,
                            c.existing_explanation,
                            c.incoming_explanation,
                            c.source_label
                        )
                    })
                    .collect();
                Ok(lines.join("\n"))
            }
            ConflictsCommand::Resolve { id, action } => {
                let conflicts = storage.list_conflicts()?;
                let Some(target) = conflicts.iter().find(|c| c.id == id).cloned() else {
                    return Err(format!("Conflict \"{id}\" not found."));
                };
                let dict = storage
                    .get_dictionary(&target.language)?
                    .unwrap_or_else(|| create_empty_dictionary_file(&target.language, None));
                let res = match action {
                    ResolveAction::Keep => ConflictResolution::KeepCurrent,
                    ResolveAction::Incoming => ConflictResolution::UseIncoming,
                };
                let (next_dict, remaining) = resolve_local_conflict(&dict, &conflicts, &id, res, None);
                if matches!(action, ResolveAction::Incoming) {
                    storage.put_dictionary(&next_dict, true)?;
                }
                storage.replace_conflicts(&remaining)?;
                Ok(format!("Resolved conflict \"{id}\"."))
            }
        },
        Command::Config { action } => match action {
            ConfigCommand::Show => {
                let cfg = storage.get_settings()?;
                let has_pwd = !storage.get_webdav_password()?.is_empty();
                let has_gh = !storage.get_github_token()?.is_empty();
                Ok(format!(
                    "Version: v{APP_VERSION}\nData dir: {}\nWebDAV URL: {}\nRoot: {}\nStarDict folder: {}\nUsername: {}\nPassword set: {}\nUpdate repo: {}\nGitHub token set: {}\nWiktionary enabled: {}\nHighlight on open: {}\nLast sync: {}",
                    storage.root().display(),
                    cfg.webdav_url,
                    cfg.webdav_root,
                    cfg.stardict_folder,
                    cfg.webdav_username,
                    if has_pwd { "yes" } else { "no" },
                    cfg.update_repo,
                    if has_gh { "yes" } else { "no" },
                    cfg.wiktionary_enabled,
                    cfg.show_highlights_by_default,
                    cfg.last_synced_at.as_deref().unwrap_or("never")
                ))
            }
            ConfigCommand::SetWebdav {
                url,
                root,
                stardict_folder,
                username,
                password,
            } => {
                let mut cfg = storage.get_settings()?;
                cfg.webdav_url = url;
                if let Some(r) = root {
                    cfg.webdav_root = r;
                }
                if let Some(sf) = stardict_folder {
                    cfg.stardict_folder = sf;
                }
                if let Some(u) = username {
                    cfg.webdav_username = u;
                }
                storage.put_settings(&cfg)?;
                if let Some(p) = password {
                    storage.set_webdav_password(&p)?;
                }
                Ok("Saved WebDAV settings locally.".to_string())
            }
            ConfigCommand::SetGithubToken { token } => {
                storage.set_github_token(&token)?;
                Ok("Saved GitHub token locally (never synced to WebDAV).".to_string())
            }
        },
    }
}
