use cfa_tool_lib::db::Database;
use cfa_tool_lib::models::{CorrectionState, DailyFocusItem, DailyFocusResult, HighlightKind};
use rusqlite::Connection;
use tempfile::tempdir;

#[test]
fn migrates_legacy_correction_states_to_three_state_model() {
    let directory = tempdir().unwrap();
    let database_path = directory.path().join("legacy.sqlite3");
    let connection = Connection::open(&database_path).unwrap();
    connection
        .execute_batch(
            "PRAGMA foreign_keys = ON;
             CREATE TABLE repositories (
                 id INTEGER PRIMARY KEY,
                 name TEXT NOT NULL,
                 path TEXT NOT NULL UNIQUE,
                 created_at INTEGER NOT NULL,
                 updated_at INTEGER NOT NULL
             );
             CREATE TABLE corrections (
                 id INTEGER PRIMARY KEY,
                 repository_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
                 citation_json TEXT NOT NULL,
                 original_text TEXT NOT NULL,
                 replacement_text TEXT NOT NULL,
                 reason TEXT NOT NULL,
                 state TEXT NOT NULL CHECK(state IN ('draft', 'proposed', 'accepted', 'rejected', 'applied')),
                 created_at INTEGER NOT NULL,
                 updated_at INTEGER NOT NULL
             );
             INSERT INTO repositories VALUES (1, 'legacy', 'legacy', 0, 0);
             INSERT INTO corrections VALUES
                 (1, 1, '{\"path\":\"a.md\",\"heading\":null,\"block_id\":null}', 'a', 'b', 'draft', 'draft', 0, 0),
                 (2, 1, '{\"path\":\"a.md\",\"heading\":null,\"block_id\":null}', 'a', 'b', 'applied', 'applied', 0, 0),
                 (3, 1, '{\"path\":\"a.md\",\"heading\":null,\"block_id\":null}', 'a', 'b', 'rejected', 'rejected', 0, 0);",
        )
        .unwrap();
    drop(connection);

    let database = Database::open(&database_path).unwrap();
    assert_eq!(database.correction(1).unwrap().state, CorrectionState::Open);
    assert_eq!(
        database.correction(2).unwrap().state,
        CorrectionState::Accepted
    );
    assert_eq!(
        database.correction(3).unwrap().state,
        CorrectionState::Rejected
    );
}

#[test]
fn migrates_legacy_daily_focus_to_cfa_l2_and_updates_uniqueness() {
    let directory = tempdir().unwrap();
    let database_path = directory.path().join("legacy-daily-focus.sqlite3");
    let connection = Connection::open(&database_path).unwrap();
    let legacy = DailyFocusResult {
        date: "2026-07-29".into(),
        items: vec![DailyFocusItem {
            title: "Legacy".into(),
            summary: "Legacy summary".into(),
            title_zh: "旧记录".into(),
            summary_zh: "旧摘要".into(),
            citations: vec![],
        }],
    };
    connection
        .execute_batch(
            "PRAGMA foreign_keys = ON;
             CREATE TABLE repositories (
                 id INTEGER PRIMARY KEY,
                 name TEXT NOT NULL,
                 path TEXT NOT NULL UNIQUE,
                 created_at INTEGER NOT NULL,
                 updated_at INTEGER NOT NULL
             );
             CREATE TABLE daily_focus (
                 id INTEGER PRIMARY KEY,
                 repository_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
                 date TEXT NOT NULL,
                 items_json TEXT NOT NULL,
                 created_at INTEGER NOT NULL,
                 UNIQUE(repository_id, date)
             );
             INSERT INTO repositories VALUES (1, 'legacy', 'legacy', 0, 0);",
        )
        .unwrap();
    connection
        .execute(
            "INSERT INTO daily_focus VALUES (7, 1, ?1, ?2, 1234)",
            rusqlite::params![legacy.date, serde_json::to_string(&legacy).unwrap()],
        )
        .unwrap();
    drop(connection);

    let database = Database::open(&database_path).unwrap();
    assert_eq!(
        database.get_daily_focus(1, "CFA L2", "2026-07-29").unwrap(),
        Some(legacy)
    );
    assert_eq!(
        database.get_daily_focus(1, "CFA L1", "2026-07-29").unwrap(),
        None
    );

    let other_scope = DailyFocusResult {
        date: "2026-07-29".into(),
        items: vec![DailyFocusItem {
            title: "Other scope".into(),
            summary: "Other summary".into(),
            title_zh: "其他范围".into(),
            summary_zh: "其他摘要".into(),
            citations: vec![],
        }],
    };
    database
        .save_daily_focus(1, "CFA L1", &other_scope)
        .unwrap();
    assert_eq!(
        database.get_daily_focus(1, "CFA L1", "2026-07-29").unwrap(),
        Some(other_scope)
    );
}

#[test]
fn migrates_legacy_highlights_to_text_kind() {
    let directory = tempdir().unwrap();
    let database_path = directory.path().join("legacy-highlights.sqlite3");
    let connection = Connection::open(&database_path).unwrap();
    connection
        .execute_batch(
            "PRAGMA foreign_keys = ON;
             CREATE TABLE repositories (
                 id INTEGER PRIMARY KEY,
                 name TEXT NOT NULL,
                 path TEXT NOT NULL UNIQUE,
                 created_at INTEGER NOT NULL,
                 updated_at INTEGER NOT NULL
             );
             CREATE TABLE highlights (
                 id INTEGER PRIMARY KEY,
                 repository_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
                 relative_path TEXT NOT NULL,
                 color TEXT NOT NULL CHECK(color IN ('yellow', 'green', 'blue', 'pink', 'purple', 'orange')),
                 exact_text TEXT NOT NULL,
                 prefix TEXT NOT NULL,
                 suffix TEXT NOT NULL,
                 start_offset INTEGER NOT NULL,
                 end_offset INTEGER NOT NULL,
                 source_hash TEXT NOT NULL,
                 created_at INTEGER NOT NULL,
                 updated_at INTEGER NOT NULL
             );
             INSERT INTO repositories VALUES (1, 'legacy', 'legacy', 0, 0);
             INSERT INTO highlights VALUES
                 (7, 1, 'note.md', 'yellow', 'duration', 'The ', ' is important.', 4, 12, 'hash', 1, 1);",
        )
        .unwrap();
    drop(connection);

    let database = Database::open(&database_path).unwrap();
    let highlights = database.list_highlights(1, "note.md").unwrap();
    assert_eq!(highlights.len(), 1);
    assert_eq!(highlights[0].id, 7);
    assert_eq!(highlights[0].kind, HighlightKind::Text);
}
