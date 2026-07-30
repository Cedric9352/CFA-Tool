use cfa_tool_lib::db::Database;
use cfa_tool_lib::models::{Citation, CreateQuestionInput};

#[test]
fn records_single_choice_attempts_and_statistics() {
    let database = Database::in_memory().unwrap();
    let question = database
        .create_question(CreateQuestionInput {
            prompt: "Which is correct?".into(),
            choices: vec!["A".into(), "B".into(), "C".into()],
            correct_index: 1,
            explanation: "B is supported by the note.".into(),
            citation: Citation {
                path: "topic.md".into(),
                heading: Some("Rule".into()),
                block_id: Some("rule-1".into()),
            },
        })
        .unwrap();

    assert!(!database.submit_attempt(question.id, 0).unwrap().is_correct);
    assert!(database.submit_attempt(question.id, 1).unwrap().is_correct);
    assert!(database.submit_attempt(question.id, 3).is_err());

    let stats = database.quiz_stats().unwrap();
    assert_eq!(stats.total_attempts, 2);
    assert_eq!(stats.correct_attempts, 1);
    assert_eq!(stats.attempted_questions, 1);
    assert_eq!(stats.accuracy, 0.5);
}
