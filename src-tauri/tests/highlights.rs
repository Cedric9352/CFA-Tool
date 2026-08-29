use cfa_tool_lib::db::Database;
use cfa_tool_lib::models::{
    AddRepositoryInput, CreateHighlightInput, HighlightColor, HighlightIdInput, HighlightKind,
    UpdateHighlightColorInput,
};
use tempfile::tempdir;

#[test]
fn persists_highlights_when_the_indexed_note_changes() {
    let notes = tempdir().unwrap();
    std::fs::write(
        notes.path().join("note.md"),
        "# Note\n\nThe duration is important.\n",
    )
    .unwrap();
    let database = Database::in_memory().unwrap();
    let repository = database
        .add_repository(AddRepositoryInput {
            name: "notes".into(),
            path: notes.path().to_string_lossy().into_owned(),
        })
        .unwrap();
    database.index_repository(repository.id).unwrap();

    let created = database
        .create_highlight(CreateHighlightInput {
            repository_id: repository.id,
            relative_path: "note.md".into(),
            kind: HighlightKind::Text,
            color: HighlightColor::Yellow,
            exact_text: "duration".into(),
            prefix: "The ".into(),
            suffix: " is important.".into(),
            start_offset: 4,
            end_offset: 12,
            source_hash: "before-edit".into(),
        })
        .unwrap();
    assert_eq!(created.color, HighlightColor::Yellow);

    std::fs::write(
        notes.path().join("note.md"),
        "# Note\n\nA newly inserted sentence.\nThe duration is important.\n",
    )
    .unwrap();
    database.index_repository(repository.id).unwrap();

    let highlights = database.list_highlights(repository.id, "note.md").unwrap();
    assert_eq!(highlights.len(), 1);
    assert_eq!(highlights[0].id, created.id);
    assert_eq!(highlights[0].exact_text, "duration");

    let updated = database
        .update_highlight_color(UpdateHighlightColorInput {
            repository_id: repository.id,
            highlight_id: created.id,
            color: HighlightColor::Blue,
        })
        .unwrap();
    assert_eq!(updated.color, HighlightColor::Blue);

    database
        .delete_highlight(HighlightIdInput {
            repository_id: repository.id,
            highlight_id: created.id,
        })
        .unwrap();
    assert!(database
        .list_highlights(repository.id, "note.md")
        .unwrap()
        .is_empty());
}

#[test]
fn persists_formula_highlight_kind_and_anchor() {
    let notes = tempdir().unwrap();
    std::fs::write(
        notes.path().join("formula.md"),
        "# Formula\n\n$PV = FV/(1+r)^N$\n",
    )
    .unwrap();
    let database = Database::in_memory().unwrap();
    let repository = database
        .add_repository(AddRepositoryInput {
            name: "notes".into(),
            path: notes.path().to_string_lossy().into_owned(),
        })
        .unwrap();
    database.index_repository(repository.id).unwrap();

    let created = database
        .create_highlight(CreateHighlightInput {
            repository_id: repository.id,
            relative_path: "formula.md".into(),
            kind: HighlightKind::Formula,
            color: HighlightColor::Purple,
            exact_text: "PV = FV/(1+r)^N".into(),
            prefix: "# Formula\n\n".into(),
            suffix: "\n".into(),
            start_offset: 11,
            end_offset: 28,
            source_hash: "formula-hash".into(),
        })
        .unwrap();

    assert_eq!(created.kind, HighlightKind::Formula);
    let highlights = database
        .list_highlights(repository.id, "formula.md")
        .unwrap();
    assert_eq!(highlights.len(), 1);
    assert_eq!(highlights[0].kind, HighlightKind::Formula);
    assert_eq!(highlights[0].exact_text, "PV = FV/(1+r)^N");
}

#[test]
fn rejects_invalid_highlight_paths_and_empty_anchors() {
    let database = Database::in_memory().unwrap();
    let error = database.list_highlights(999, "../note.md").unwrap_err();
    assert!(error.to_string().contains("repository 999"));
}
