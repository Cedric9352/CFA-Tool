use cfa_tool_lib::db::Database;
use cfa_tool_lib::models::{
    AddRepositoryInput, Citation, CorrectionAction, CorrectionState, CreateCorrectionInput,
};
use tempfile::tempdir;

fn create_correction(database: &Database, repository_id: i64, reason: &str) -> i64 {
    database
        .create_correction(CreateCorrectionInput {
            repository_id,
            citation: Citation {
                path: "note.md".into(),
                heading: Some("Heading".into()),
                block_id: Some("fact-1".into()),
            },
            original_text: "old".into(),
            replacement_text: "new".into(),
            reason: reason.into(),
        })
        .unwrap()
        .id
}

#[test]
fn persists_filters_and_reopens_corrections() {
    let directory = tempdir().unwrap();
    let database = Database::in_memory().unwrap();
    let repository = database
        .add_repository(AddRepositoryInput {
            name: "notes".into(),
            path: directory.path().to_string_lossy().into_owned(),
        })
        .unwrap();
    let accepted_id = create_correction(&database, repository.id, "accepted reason");
    let open_id = create_correction(&database, repository.id, "open reason");

    let created = database.correction(accepted_id).unwrap();
    assert_eq!(created.state, CorrectionState::Open);
    let accepted = database
        .transition_correction(accepted_id, CorrectionAction::Accept)
        .unwrap();
    assert_eq!(accepted.state, CorrectionState::Accepted);

    let filtered = database
        .list_corrections(Some(repository.id), Some(CorrectionState::Accepted))
        .unwrap();
    assert_eq!(filtered.len(), 1);
    assert_eq!(filtered[0].id, accepted_id);

    let open = database
        .list_corrections(Some(repository.id), Some(CorrectionState::Open))
        .unwrap();
    assert_eq!(open.len(), 1);
    assert_eq!(open[0].id, open_id);

    let reopened = database
        .transition_correction(accepted_id, CorrectionAction::Reopen)
        .unwrap();
    assert_eq!(reopened.state, CorrectionState::Open);
    assert!(database
        .transition_correction(accepted_id, CorrectionAction::Reopen)
        .is_err());
}
