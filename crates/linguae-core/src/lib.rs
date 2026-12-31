pub mod dictionary;
pub mod importers;
pub mod markup;
pub mod merge;
pub mod models;
pub mod normalize;
pub mod storage;
pub mod sync;
pub mod updater;

pub use dictionary::*;
pub use importers::*;
pub use markup::*;
pub use merge::*;
pub use models::*;
pub use normalize::*;
pub use storage::*;
pub use sync::*;
pub use updater::*;

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::{write::GzEncoder, Compression};
    use std::io::Write;
    use tempfile::tempdir;

    #[test]
    fn parses_german_separable_verb_fixture_and_preserves_local_conflicts() {
        let parsed = parse_annotated_text_file(
            SAMPLE_GERMAN_LINGUAE_MD,
            Some("2026-12-30T10:00:00.000Z"),
            Some("de-1"),
        );
        assert!(parsed.ok);
        assert!(parsed.issues.is_empty());
        let doc = parsed.document.unwrap();
        assert_eq!(doc.language, "de");
        assert_eq!(doc.annotations["1"].lemma.as_deref(), Some("gehen"));
        assert_eq!(doc.annotations["2"].lemma.as_deref(), Some("anfangen"));

        let base = create_empty_dictionary_file("de", Some("2026-12-30T09:00:00.000Z"));
        let first = apply_dictionary_import(
            &base,
            &parsed.proposed_dictionary_entries,
            "sample.linguae.md",
            Some("2026-12-30T10:00:00.000Z"),
        );
        assert_eq!(first.summary.added, 2);
        assert!(first.new_conflicts.is_empty());

        // Import conflicting explanation -> must NOT overwrite existing entry
        let conflict_res = apply_dictionary_import(
            &first.dictionary,
            &[ProposedDictionaryEntry {
                headword: "gehen".to_string(),
                explanation: Some("to depart; to leave".to_string()),
                details: None,
            }],
            "second.yaml",
            Some("2026-12-30T11:00:00.000Z"),
        );
        assert_eq!(conflict_res.summary.conflicts, 1);
        assert_eq!(conflict_res.dictionary.entries["gehen"].explanation, "to go; to walk");
        assert_eq!(conflict_res.new_conflicts.len(), 1);
        let serialized = serde_json::to_string(&conflict_res.dictionary).unwrap();
        assert!(!serialized.contains("to depart; to leave"));
    }

    #[test]
    fn parses_escaped_braces_and_removes_discontiguous_spans() {
        let input = "Literal \\{{keep}} and {{fängt|2}} heute {{an|2}}.";
        let parsed = parse_body_markup(input);
        assert!(parsed.errors.is_empty());
        assert_eq!(parsed.plain_text, "Literal {{keep}} and fängt heute an.");
        assert_eq!(
            remove_annotation_from_markup(input, "2"),
            "Literal \\{{keep}} and fängt heute an."
        );
    }

    #[test]
    fn parses_stardict_with_gzip_dict_dz() {
        let def = b"<b>n.</b> poison; toxin";
        let mut idx = Vec::new();
        idx.extend_from_slice(b"Gift\0");
        idx.extend_from_slice(&0u32.to_be_bytes());
        idx.extend_from_slice(&(def.len() as u32).to_be_bytes());

        let mut gz = GzEncoder::new(Vec::new(), Compression::default());
        gz.write_all(def).unwrap();
        let dict_dz = gz.finish().unwrap();

        let ifo = "StarDict's dict ifo file\nbookname=DE-EN\nsametypesequence=h\n";
        let reader = StarDictReader::from_bytes(ifo, &idx, &dict_dz).unwrap();
        assert_eq!(reader.word_count(), 1);
        assert_eq!(
            reader.lookup("gift", 5),
            vec![("Gift".to_string(), "n. poison; toxin".to_string())]
        );
    }

    #[test]
    fn parses_webdav_multistatus_and_roundtrips_local_storage() {
        let xml = r#"<D:multistatus xmlns:D="DAV:">
            <D:response><D:href>/linguae/texts/</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop></D:propstat></D:response>
            <D:response><D:href>/linguae/texts/a%20b.json</D:href><D:propstat><D:prop><D:getetag>"v1"</D:getetag></D:prop></D:propstat></D:response>
        </D:multistatus>"#;
        let entries = parse_multistatus_xml(xml);
        assert_eq!(entries.len(), 2);
        assert!(entries[0].is_collection);
        assert_eq!(entries[1].name, "a b.json");
        assert_eq!(entries[1].etag.as_deref(), Some("\"v1\""));

        let dir = tempdir().unwrap();
        let storage = LocalFileStorage::open(dir.path().to_path_buf()).unwrap();
        let parsed = parse_annotated_text_file(SAMPLE_GERMAN_LINGUAE_MD, None, Some("t1"));
        storage.put_text(&parsed.document.unwrap(), true).unwrap();
        assert_eq!(storage.list_texts(false).unwrap().len(), 1);
        storage.set_webdav_password("pw-secret").unwrap();
        assert_eq!(storage.get_webdav_password().unwrap(), "pw-secret");

        let note = NoteItem {
            schema_version: 1,
            id: "note-1".to_string(),
            header: "Grammar Note".to_string(),
            content: "Verb-second rule.".to_string(),
            created_at: "2026-12-31T00:00:00.000Z".to_string(),
            updated_at: "2026-12-31T00:00:00.000Z".to_string(),
            deleted_at: None,
        };
        storage.put_note(&note, true).unwrap();
        assert_eq!(storage.list_notes(false).unwrap().len(), 1);
        assert!(storage.get_note_sync_record("note-1").unwrap().unwrap().dirty);

        let markup = "Er {{ging|1}} gestern.";
        let with_note = insert_note_citation_at_plain_offset(markup, 7, "n1").unwrap();
        assert_eq!(with_note, "Er {{ging|1}}[^n1] gestern.");
        let parsed_note = parse_body_markup(&with_note);
        assert_eq!(parsed_note.plain_text, "Er ging gestern.");
        assert_eq!(parsed_note.referenced_note_citation_ids, vec!["n1"]);
        assert_eq!(remove_note_citation_from_markup(&with_note, "n1"), markup);

        let md_with_notes = r#"---
title: Notes Test
language: de
---

Er {{ging|1}}[^n1] los.

---annotations---
1:
  lemma: gehen
  explanation: to go

---notes---
n1:
  header: V2 Rule
  content: Verb stands second.
"#;
        let parsed_md = parse_annotated_text_file(md_with_notes, None, Some("nt1"));
        assert!(parsed_md.ok);
        assert_eq!(parsed_md.proposed_notes.len(), 1);
        assert_eq!(parsed_md.proposed_notes[0].citation_id, "n1");
        assert_eq!(parsed_md.proposed_notes[0].header, "V2 Rule");

        let notes_yaml = "notes:\n  - header: One\n    content: Body one\n  - header: One\n    content: Body one\n";
        let batch = parse_notes_batch_file(notes_yaml, "auto");
        assert!(batch.ok);
        assert_eq!(batch.notes.len(), 1);
        assert_eq!(batch.issues.len(), 1);
    }
}
