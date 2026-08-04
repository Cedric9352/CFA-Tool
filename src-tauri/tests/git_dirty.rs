use cfa_tool_lib::db::Database;
use cfa_tool_lib::error::AppError;
use cfa_tool_lib::git::{status, sync_remote_mirror};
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

fn git_output(directory: &Path, args: &[&str]) -> String {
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
    String::from_utf8_lossy(&output.stdout).trim().to_string()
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

/// Create a remote repository with one commit and a local read-only mirror clone.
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
    let (remote, local) = cloned_pair();
    commit_file(&remote_repo(&remote), "note.md", "v2", "second");
    std::fs::write(local_repo(&local).join("note.md"), "dirty").unwrap();

    let current = status(local_repo(&local)).unwrap();
    assert!(current.dirty);
    let branch = git_output(&local_repo(&local), &["branch", "--show-current"]);
    let remote_tracking = format!("origin/{branch}");
    let old_remote_tracking = git_output(
        &local_repo(&local),
        &["rev-parse", remote_tracking.as_str()],
    );

    let outcome = sync_remote_mirror(local_repo(&local), None, None).unwrap();
    assert_eq!(outcome.status, GitSyncStatus::Dirty);
    assert_eq!(
        std::fs::read_to_string(local_repo(&local).join("note.md")).unwrap(),
        "dirty"
    );
    assert_eq!(
        git_output(
            &local_repo(&local),
            &["rev-parse", remote_tracking.as_str()]
        ),
        old_remote_tracking,
        "dirty repositories must be rejected before fetch"
    );
}

#[test]
fn untracked_files_are_treated_as_local_changes() {
    let (_remote, local) = cloned_pair();
    std::fs::write(local_repo(&local).join("draft.md"), "draft").unwrap();

    let outcome = sync_remote_mirror(local_repo(&local), None, None).unwrap();
    assert_eq!(outcome.status, GitSyncStatus::Dirty);
    assert!(local_repo(&local).join("draft.md").is_file());
}

#[test]
fn git_operations_reject_a_subdirectory_of_the_repository_root() {
    let directory = tempdir().unwrap();
    git(directory.path(), &["init"]);
    let nested = directory.path().join("nested");
    std::fs::create_dir(&nested).unwrap();

    let status_error = status(&nested).expect_err("status must require the exact git root");
    assert!(matches!(status_error, AppError::Git(_)));

    let sync_error = sync_remote_mirror(&nested, Some("origin"), Some("main"))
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

    let outcome = sync_remote_mirror(local_repo(&local), None, None).unwrap();
    assert_eq!(outcome.status, GitSyncStatus::UpToDate);
    assert_eq!(outcome.ahead, 0);
    assert_eq!(outcome.behind, 0);
}

#[test]
fn remote_commits_are_mirrored_and_counted() {
    let (remote, local) = cloned_pair();
    commit_file(&remote_repo(&remote), "note.md", "v2", "second");

    let outcome = sync_remote_mirror(local_repo(&local), None, None).unwrap();
    assert_eq!(outcome.status, GitSyncStatus::Synced);
    assert_eq!(outcome.ahead, 0);
    assert_eq!(outcome.behind, 1);
    assert_eq!(
        std::fs::read_to_string(local_repo(&local).join("note.md")).unwrap(),
        "v2"
    );
    assert_eq!(
        git_output(&local_repo(&local), &["rev-parse", "HEAD"]),
        git_output(&remote_repo(&remote), &["rev-parse", "HEAD"])
    );
}

#[test]
fn local_only_commits_are_discarded_in_the_read_only_mirror() {
    let (remote, local) = cloned_pair();
    commit_file(&local_repo(&local), "local.md", "local", "local change");

    let outcome = sync_remote_mirror(local_repo(&local), None, None).unwrap();
    assert_eq!(outcome.status, GitSyncStatus::Synced);
    assert_eq!(outcome.ahead, 1);
    assert_eq!(outcome.behind, 0);
    assert!(!local_repo(&local).join("local.md").exists());
    assert_eq!(
        git_output(&local_repo(&local), &["rev-parse", "HEAD"]),
        git_output(&remote_repo(&remote), &["rev-parse", "HEAD"])
    );
}

#[test]
fn rewritten_remote_history_is_mirrored_after_force_push() {
    let (remote, local) = cloned_pair();
    let remote_path = remote_repo(&remote);
    let local_path = local_repo(&local);
    let initial = git_output(&remote_path, &["rev-parse", "HEAD"]);

    commit_file(&remote_path, "note.md", "v2", "small change one");
    commit_file(&remote_path, "extra.md", "extra", "small change two");
    let first_sync = sync_remote_mirror(&local_path, None, None).unwrap();
    assert_eq!(first_sync.status, GitSyncStatus::Synced);
    let old_tip = git_output(&local_path, &["rev-parse", "HEAD"]);

    git(&remote_path, &["reset", "--hard", &initial]);
    std::fs::write(remote_path.join("note.md"), "squashed v3").unwrap();
    std::fs::write(remote_path.join("final.md"), "final").unwrap();
    git(&remote_path, &["add", "note.md", "final.md"]);
    git(&remote_path, &["commit", "-m", "squashed replacement"]);
    let rewritten_tip = git_output(&remote_path, &["rev-parse", "HEAD"]);
    assert_ne!(old_tip, rewritten_tip);

    let outcome = sync_remote_mirror(&local_path, None, None).unwrap();
    assert_eq!(outcome.status, GitSyncStatus::Synced);
    assert!(outcome.ahead > 0);
    assert!(outcome.behind > 0);
    assert_eq!(
        git_output(&local_path, &["rev-parse", "HEAD"]),
        rewritten_tip
    );
    assert_eq!(
        std::fs::read_to_string(local_path.join("note.md")).unwrap(),
        "squashed v3"
    );
    assert!(local_path.join("final.md").is_file());
    assert!(!local_path.join("extra.md").exists());
}
