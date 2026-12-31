mod cli;
mod tui;

use clap::Parser;
use cli::{execute_cli, Cli, Command};
use linguae_core::LocalFileStorage;

fn main() {
    linguae_core::cleanup_old_binary();
    let args = Cli::parse();
    let storage = match args.data_dir {
        Some(dir) => LocalFileStorage::open(dir),
        None => LocalFileStorage::open_default(),
    };

    let storage = match storage {
        Ok(s) => s,
        Err(err) => {
            eprintln!("Error opening local storage: {err}");
            std::process::exit(1);
        }
    };

    match args.command {
        None | Some(Command::Tui) => {
            if let Err(err) = tui::run_tui(storage) {
                eprintln!("TUI error: {err}");
                std::process::exit(1);
            }
        }
        Some(cmd) => match execute_cli(&storage, cmd) {
            Ok(output) => println!("{output}"),
            Err(err) => {
                eprintln!("Error: {err}");
                std::process::exit(1);
            }
        },
    }
}

#[cfg(test)]
mod tests {
    use super::cli::{
        execute_cli, Command, ConflictsCommand, DictCommand, ImportKind, ResolveAction,
        TextsCommand,
    };
    use super::tui::{
        LABEL_DETAILS, LABEL_EDIT, LABEL_EDIT_TEXT, LABEL_EXPLANATION, LABEL_HERE,
        LABEL_IMPORT_FROM,
    };
    use linguae_core::LocalFileStorage;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn tui_labels_enforce_terminology_contract() {
        let all = [
            LABEL_EXPLANATION,
            LABEL_HERE,
            LABEL_DETAILS,
            LABEL_EDIT,
            LABEL_IMPORT_FROM,
            LABEL_EDIT_TEXT,
        ]
        .join(" ")
        .to_lowercase();
        assert!(!all.contains("default"));
        assert!(!all.contains("contextual"));
    }

    #[test]
    fn cli_end_to_end_sample_import_and_local_conflict() {
        let dir = tempdir().unwrap();
        let storage = LocalFileStorage::open(dir.path().to_path_buf()).unwrap();

        let loaded = execute_cli(
            &storage,
            Command::Texts {
                action: TextsCommand::LoadSample,
            },
        )
        .unwrap();
        assert!(loaded.contains("Der Spaziergang"));

        let list = execute_cli(
            &storage,
            Command::Texts {
                action: TextsCommand::List,
            },
        )
        .unwrap();
        assert!(list.contains("Der Spaziergang"));

        // Write conflicting batch YAML
        let batch_path = dir.path().join("conflict.linguae-dict.yaml");
        fs::write(
            &batch_path,
            "language: de\nentries:\n  - headword: gehen\n    explanation: to depart\n",
        )
        .unwrap();
        let imp = execute_cli(
            &storage,
            Command::Import {
                file: batch_path,
                kind: ImportKind::Auto,
            },
        )
        .unwrap();
        assert!(imp.contains("1 local-only conflicts"));

        // Original Explanation preserved
        let dict_out = execute_cli(
            &storage,
            Command::Dict {
                action: DictCommand::List {
                    language: "de".into(),
                },
            },
        )
        .unwrap();
        assert!(dict_out.contains("to go; to walk"));

        // Conflict listed & resolvable
        let conflicts = storage.list_conflicts().unwrap();
        assert_eq!(conflicts.len(), 1);
        execute_cli(
            &storage,
            Command::Conflicts {
                action: ConflictsCommand::Resolve {
                    id: conflicts[0].id.clone(),
                    action: ResolveAction::Keep,
                },
            },
        )
        .unwrap();
        assert!(storage.list_conflicts().unwrap().is_empty());
    }
}
