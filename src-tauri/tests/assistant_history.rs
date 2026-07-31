use cfa_tool_lib::db::Database;
use cfa_tool_lib::models::{
    AddRepositoryInput, AnswerQuestionResult, AssistantRequestKind, Citation,
};
use tempfile::tempdir;

fn answer(label: &str) -> AnswerQuestionResult {
    AnswerQuestionResult {
        verdict: "mixed".into(),
        notes_answer: format!("English notes answer for {label}."),
        notes_answer_zh: format!("{label} 的中文 notes answer，保留 duration。"),
        llm_supplement: Some(format!("English supplement for {label}.")),
        llm_supplement_zh: Some(format!("{label} 的中文 supplement。")),
        citations: vec![Citation {
            path: "note.md".into(),
            heading: Some("Note".into()),
            block_id: None,
        }],
    }
}

#[test]
fn persists_and_lists_bilingual_assistant_history_newest_first() {
    let notes = tempdir().unwrap();
    std::fs::write(notes.path().join("note.md"), "# Note\n\nCFA content").unwrap();
    let database = Database::in_memory().unwrap();
    let repository = database
        .add_repository(AddRepositoryInput {
            name: "notes".into(),
            path: notes.path().to_string_lossy().into_owned(),
        })
        .unwrap();

    let first = database
        .save_assistant_history(
            repository.id,
            AssistantRequestKind::Question,
            "Why does duration matter?",
            0,
            &answer("duration"),
        )
        .unwrap();
    let second = database
        .save_assistant_history(
            repository.id,
            AssistantRequestKind::Exercise,
            "Solve the bond exercise.",
            2,
            &answer("bond"),
        )
        .unwrap();

    let history = database.list_assistant_history(repository.id, 200).unwrap();
    assert_eq!(history.len(), 2);
    assert_eq!(history[0], second);
    assert_eq!(history[1], first);
    assert_eq!(
        history[0].result.notes_answer_zh,
        "bond 的中文 notes answer，保留 duration。"
    );
    assert_eq!(history[0].image_count, 2);
}
