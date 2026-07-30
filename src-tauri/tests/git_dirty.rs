use cfa_tool_lib::db::Database;
use cfa_tool_lib::error::AppError;
use cfa_tool_lib::git::{status, sync_ff_only};
use cfa_tool_lib::models::{AddRepositoryInput, GitSyncStatus};
use std::path::Path;
use std::process::Command;
use tempfile::tempdir;

fn git(directory: &Path, args: &[&str]) {
    let output = Command::new("git")
        .args(args)
        .current_dir(directory)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "git {:?} failed: {}",
        args,
        String::from_utf8_lossy(&output.stderr)
    );
}

fn init_repository(directory: &Path) {
    git(directory, &["init"]);
    git(directory, &["config", "user.email", "test@example.com"]);
    git(directory, &["config", "user.name", "Test"]);
}

fn commit_file(directory: &Path, name: &str, content: &str, message: &str) {
    std::fs::write(directory.join(name), content).unwrap();
    git(directory, &["add", name]);
    git(directory, &["commit", "-m", message]);
}

/// Create a remote repository with one commit and a local clone of it.
fn cloned_pair() -> (tempfile::TempDir, tempfile::TempDir) {
    let remote = tempdir().unwrap();
    let local = tempdir().unwrap();
    std::fs::create_dir(remote.path().join("repo")).unwrap();
    init_repository(&remote.path().join("repo"));
    commit_file(&remote.path().join("repo"), "note.md", "v1", "initial");
    git(
        local.path(),
        &[
            "clone",
            &remote.path().join("repo").to_string_lossy(),
            "repo",
        ],
    );
    init_repository(&local.path().join("repo"));
    (remote, local)
}

fn remote_repo(remote: &tempfile::TempDir) -> std::path::PathBuf {
    remote.path().join("repo")
}

fn local_repo(local: &tempfile::TempDir) -> std::path::PathBuf {
    local.path().join("repo")
}

#[test]
fn dirty_repository_is_reported_and_sync_is_refused_before_fetch() {
    let directory = tempdir().unwrap();
    init_repository(directory.path());
    commit_file(directory.path(), "note.md", "initial", "initial");

    std::fs::write(directory.path().join("note.md"), "dirty").unwrap();
    let current = status(directory.path()).unwrap();
    assert!(current.dirty);
    assert!(current
        .entries
        .iter()
        .any(|entry| entry.contains("note.md")));

    let error = sync_ff_only(directory.path(), Some("does-not-exist"), Some("main"), true)
        .expect_err("sync must fail when the remote cannot be fetched");
    assert!(matches!(error, AppError::Git(_)));
}

#[test]
fn git_operations_reject_a_subdirectory_of_the_repository_root() {
    let directory = tempdir().unwrap();
    git(directory.path(), &["init"]);
    let nested = directory.path().join("nested");
    std::fs::create_dir(&nested).unwrap();

    let status_error = status(&nested).expect_err("status must require the exact git root");
    assert!(matches!(status_error, AppError::Git(_)));

    let sync_error = sync_ff_only(&nested, Some("origin"), Some("main"), true)
        .expect_err("sync must require the exact git root");
    assert!(matches!(sync_error, AppError::Git(_)));
}

#[test]
fn registering_a_git_subdirectory_is_rejected() {
    let directory = tempdir().unwrap();
    git(directory.path(), &["init"]);
    let nested = directory.path().join("nested");
    std::fs::create_dir(&nested).unwrap();

    let database = Database::in_memory().unwrap();
    let error = database
        .add_repository(AddRepositoryInput {
            name: "nested".into(),
            path: nested.to_string_lossy().into_owned(),
        })
        .expect_err("a git subdirectory must not be registered as a repository");
    assert!(matches!(error, AppError::Git(_)));
}

#[test]
fn dirty_worktree_skips_the_merge_but_still_fetches() {
    let (remote, local) = cloned_pair();
    commit_file(&remote_repo(&remote), "note.md", "v2", "second");
    std::fs::write(local_repo(&local).join("note.md"), "dirty").unwrap();

    let outcome = sync_ff_only(local_repo(&local), None, None, true).unwrap();
    assert_eq!(outcome.status, GitSyncStatus::Dirty);
    assert_eq!(outcome.behind, 1);
    assert_eq!(
        std::fs::read_to_string(local_repo(&local).join("note.md")).unwrap(),
        "dirty"
    );
}

#[test]
fn non_git_directories_report_git_errors_only_when_git_is_used() {
    let directory = tempdir().unwrap();
    let database = Database::in_memory().unwrap();
    database
        .add_repository(AddRepositoryInput {
            name: "notes".into(),
            path: directory.path().to_string_lossy().into_owned(),
        })
        .expect("plain directories must remain valid indexing roots");

    let error = status(directory.path()).expect_err("status must reject a non-git directory");
    assert!(matches!(error, AppError::Git(_)));
}

#[test]
fn up_to_date_clone_reports_zero_ahead_and_behind() {
    let (_remote, local) = cloned_pair();

    let outcome = sync_ff_only(local_repo(&local), None, None, true).unwrap();
    assert_eq!(outcome.status, GitSyncStatus::UpToDate);
    assert_eq!(outcome.ahead, 0);
    assert_eq!(outcome.behind, 0);
}

#[test]
fn remote_commits_are_counted_and_fast_forwarded_when_requested() {
    let (remote, local) = cloned_pair();
    commit_file(&remote_repo(&remote), "note.md", "v2", "second");

    let outcome = sync_ff_only(local_repo(&local), None, None, false).unwrap();
    assert_eq!(outcome.status, GitSyncStatus::HasUpdates);
    assert_eq!(outcome.ahead, 0);
    assert_eq!(outcome.behind, 1);
    assert_eq!(
        std::fs::read_to_string(local_repo(&local).join("note.md")).unwrap(),
        "v1"
    );

    let outcome = sync_ff_only(local_repo(&local), None, None, true).unwrap();
    assert_eq!(outcome.status, GitSyncStatus::FastForwarded);
    assert_eq!(outcome.behind, 1);
    assert_eq!(
        std::fs::read_to_string(local_repo(&local).join("note.md")).unwrap(),
        "v2"
    );
}

#[test]
fn local_commits_are_reported_as_ahead() {
    let (_remote, local) = cloned_pair();
    commit_file(&local_repo(&local), "local.md", "local", "local change");

    let outcome = sync_ff_only(local_repo(&local), None, None, true).unwrap();
    assert_eq!(outcome.status, GitSyncStatus::Ahead);
    assert_eq!(outcome.ahead, 1);
    assert_eq!(outcome.behind, 0);
}

#[test]
fn diverged_histories_are_reported_without_merging() {
    let (remote, local) = cloned_pair();
    commit_file(
        &remote_repo(&remote),
        "remote.md",
        "remote",
        "remote change",
    );
    commit_file(&local_repo(&local), "local.md", "local", "local change");

    let outcome = sync_ff_only(local_repo(&local), None, None, true).unwrap();
    assert_eq!(outcome.status, GitSyncStatus::Diverged);
    assert_eq!(outcome.ahead, 1);
    assert_eq!(outcome.behind, 1);
    assert!(!local_repo(&local).join("remote.md").exists());
}
