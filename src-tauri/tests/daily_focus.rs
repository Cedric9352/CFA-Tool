use cfa_tool_lib::db::Database;
use cfa_tool_lib::models::{AddRepositoryInput, Citation, DailyFocusItem, DailyFocusResult};
use tempfile::tempdir;

fn focus(date: &str, title: &str, path: Option<&str>) -> DailyFocusResult {
    DailyFocusResult {
        date: date.into(),
        items: vec![DailyFocusItem {
            title: title.into(),
            summary: "Review this point.".into(),
            title_zh: title.into(),
            summary_zh: "复习这个 knowledge point。".into(),
            citations: path
                .map(|path| {
                    vec![Citation {
                        path: path.into(),
                        heading: None,
                        block_id: None,
                    }]
                })
                .unwrap_or_default(),
        }],
    }
}

#[test]
fn caches_and_overwrites_daily_focus_within_one_scope() {
    let notes = tempdir().unwrap();
    let database = Database::in_memory().unwrap();
    let repository = database
        .add_repository(AddRepositoryInput {
            name: "notes".into(),
            path: notes.path().to_string_lossy().into_owned(),
        })
        .unwrap();

    let level_two = focus("2026-07-29", "Duration", None);
    let level_one = focus("2026-07-29", "Ethics", None);
    database
        .save_daily_focus(repository.id, " CFA L2 ", &level_two)
        .unwrap();
    database
        .save_daily_focus(repository.id, "CFA L1", &level_one)
        .unwrap();
    assert_eq!(
        database
            .get_daily_focus(repository.id, "CFA L2", "2026-07-29")
            .unwrap(),
        Some(level_two.clone())
    );
    assert_eq!(
        database
            .get_daily_focus(repository.id, "CFA L1", "2026-07-29")
            .unwrap(),
        Some(level_one)
    );

    let replacement = focus("2026-07-29", "Convexity", None);
    database
        .save_daily_focus(repository.id, "CFA L2", &replacement)
        .unwrap();
    assert_eq!(
        database
            .get_daily_focus(repository.id, "CFA L2", "2026-07-29")
            .unwrap(),
        Some(replacement)
    );
}

#[test]
fn lists_daily_focus_history_only_for_the_requested_scope() {
    let notes = tempdir().unwrap();
    let database = Database::in_memory().unwrap();
    let repository = database
        .add_repository(AddRepositoryInput {
            name: "notes".into(),
            path: notes.path().to_string_lossy().into_owned(),
        })
        .unwrap();

    for date in ["2026-07-27", "2026-07-29", "2026-07-28"] {
        database
            .save_daily_focus(repository.id, "CFA L2", &focus(date, date, None))
            .unwrap();
    }
    database
        .save_daily_focus(
            repository.id,
            "CFA L1",
            &focus("2026-07-30", "other scope", None),
        )
        .unwrap();

    let history = database
        .list_daily_focus(repository.id, "CFA L2", 2)
        .unwrap();
    assert_eq!(
        history
            .iter()
            .map(|result| result.date.as_str())
            .collect::<Vec<_>>(),
        vec!["2026-07-29", "2026-07-28"]
    );
    assert_eq!(
        database
            .list_daily_focus(repository.id, "CFA L2", 0)
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn rotates_sources_and_documents_only_within_the_requested_scope() {
    let notes = tempdir().unwrap();
    for scope in ["CFA L2", "CFA L1"] {
        std::fs::create_dir_all(notes.path().join(scope)).unwrap();
    }
    for path in ["a.md", "b.md", "c.md"] {
        std::fs::write(
            notes.path().join("CFA L2").join(path),
            format!("# {path}\n\nCFA content"),
        )
        .unwrap();
    }
    std::fs::write(
        notes.path().join("CFA L1").join("other.md"),
        "# Other\n\nOther scope",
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

    let save_usage = |scope: &str, date: &str, path: &str| {
        database
            .save_daily_focus(repository.id, scope, &focus(date, path, Some(path)))
            .unwrap();
    };
    save_usage("CFA L2", "2026-07-29", "CFA L2/a.md");
    save_usage("CFA L2", "2026-07-28", "CFA L2/b.md");
    save_usage("CFA L1", "2026-07-30", "CFA L2/c.md");

    let unused_first = database
        .daily_focus_sources(repository.id, "CFA L2", 1)
        .unwrap();
    assert_eq!(unused_first[0].citation.path, "CFA L2/c.md");

    save_usage("CFA L2", "2026-07-27", "CFA L2/c.md");
    let rotated = database
        .daily_focus_sources(repository.id, "CFA L2", 3)
        .unwrap();
    assert_eq!(
        rotated
            .iter()
            .map(|source| source.citation.path.as_str())
            .collect::<Vec<_>>(),
        vec!["CFA L2/c.md", "CFA L2/b.md", "CFA L2/a.md"]
    );
    assert!(rotated
        .iter()
        .all(|source| source.citation.path.starts_with("CFA L2/")));
}

#[test]
fn rejects_invalid_daily_focus_scopes() {
    let notes = tempdir().unwrap();
    let database = Database::in_memory().unwrap();
    let repository = database
        .add_repository(AddRepositoryInput {
            name: "notes".into(),
            path: notes.path().to_string_lossy().into_owned(),
        })
        .unwrap();
    let result = focus("2026-07-29", "Duration", None);

    for scope in [
        "",
        "   ",
        "CFA L2/Equity",
        r"CFA L2\Equity",
        "CFA..L2",
        "..",
    ] {
        assert!(database
            .get_daily_focus(repository.id, scope, "2026-07-29")
            .is_err());
        assert!(database
            .save_daily_focus(repository.id, scope, &result)
            .is_err());
        assert!(database.list_daily_focus(repository.id, scope, 10).is_err());
        assert!(database
            .daily_focus_sources(repository.id, scope, 10)
            .is_err());
    }
}
