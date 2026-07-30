use cfa_tool_lib::db::Database;
use cfa_tool_lib::models::{AddRepositoryInput, Citation, DailyFocusItem, DailyFocusResult};
use tempfile::tempdir;

#[test]
fn stores_and_overwrites_daily_focus_for_one_repository_and_date() {
    let notes = tempdir().unwrap();
    std::fs::write(notes.path().join("note.md"), "# Note\n\nCFA content").unwrap();
    let database = Database::in_memory().unwrap();
    let repository = database
        .add_repository(AddRepositoryInput {
            name: "notes".into(),
            path: notes.path().to_string_lossy().into_owned(),
        })
        .unwrap();

    let result = DailyFocusResult {
        date: "2026-07-29".into(),
        items: vec![DailyFocusItem {
            title: "Duration".into(),
            summary: "Review duration.".into(),
            citations: vec![Citation {
                path: "note.md".into(),
                heading: Some("Note".into()),
                block_id: None,
            }],
        }],
    };
    database.save_daily_focus(repository.id, &result).unwrap();
    assert_eq!(
        database
            .get_daily_focus(repository.id, "2026-07-29")
            .unwrap(),
        Some(result.clone())
    );

    let mut replacement = result;
    replacement.items[0].title = "Convexity".into();
    database
        .save_daily_focus(repository.id, &replacement)
        .unwrap();
    assert_eq!(
        database
            .get_daily_focus(repository.id, "2026-07-29")
            .unwrap(),
        Some(replacement)
    );
}

#[test]
fn lists_daily_focus_history_newest_first_with_clamped_limit() {
    let notes = tempdir().unwrap();
    std::fs::write(notes.path().join("note.md"), "# Note\n\nCFA content").unwrap();
    let database = Database::in_memory().unwrap();
    let repository = database
        .add_repository(AddRepositoryInput {
            name: "notes".into(),
            path: notes.path().to_string_lossy().into_owned(),
        })
        .unwrap();

    for date in ["2026-07-27", "2026-07-29", "2026-07-28"] {
        database
            .save_daily_focus(
                repository.id,
                &DailyFocusResult {
                    date: date.into(),
                    items: vec![DailyFocusItem {
                        title: date.into(),
                        summary: "Review this point.".into(),
                        citations: vec![],
                    }],
                },
            )
            .unwrap();
    }

    let history = database.list_daily_focus(repository.id, 2).unwrap();
    assert_eq!(
        history
            .iter()
            .map(|result| result.date.as_str())
            .collect::<Vec<_>>(),
        vec!["2026-07-29", "2026-07-28"]
    );
    assert_eq!(
        database.list_daily_focus(repository.id, 0).unwrap().len(),
        1
    );
}
