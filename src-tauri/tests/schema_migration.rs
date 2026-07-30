use cfa_tool_lib::db::Database;
use cfa_tool_lib::models::CorrectionState;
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
