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
            title_zh: "复习 duration".into(),
            summary_zh: "复习 duration。".into(),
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
                        title_zh: date.into(),
                        summary_zh: "复习这个 knowledge point。".into(),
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

#[test]
fn rotates_daily_focus_sources_from_unused_to_least_recently_used() {
    let notes = tempdir().unwrap();
    for path in ["a.md", "b.md", "c.md"] {
        std::fs::write(notes.path().join(path), format!("# {path}\n\nCFA content")).unwrap();
    }
    let database = Database::in_memory().unwrap();
    let repository = database
        .add_repository(AddRepositoryInput {
            name: "notes".into(),
            path: notes.path().to_string_lossy().into_owned(),
        })
        .unwrap();
    database.index_repository(repository.id).unwrap();

    let save_usage = |date: &str, path: &str| {
        database
            .save_daily_focus(
                repository.id,
                &DailyFocusResult {
                    date: date.into(),
                    items: vec![DailyFocusItem {
                        title: format!("Review {path}"),
                        summary: "Review this point.".into(),
                        title_zh: format!("复习 {path}"),
                        summary_zh: "复习这个 knowledge point。".into(),
                        citations: vec![Citation {
                            path: path.into(),
                            heading: None,
                            block_id: None,
                        }],
                    }],
                },
            )
            .unwrap();
    };
    save_usage("2026-07-29", "a.md");
    save_usage("2026-07-28", "b.md");

    let unused_first = database.daily_focus_sources(repository.id, 1).unwrap();
    assert_eq!(unused_first[0].citation.path, "c.md");

    save_usage("2026-07-27", "c.md");
    let rotated = database.daily_focus_sources(repository.id, 3).unwrap();
    assert_eq!(
        rotated
            .iter()
            .map(|source| source.citation.path.as_str())
            .collect::<Vec<_>>(),
        vec!["c.md", "b.md", "a.md"]
    );
}
