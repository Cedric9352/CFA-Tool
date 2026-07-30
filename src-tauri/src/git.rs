use crate::error::{AppError, AppResult};
use crate::models::{GitStatusResult, GitSyncOutcome, GitSyncStatus};
use crate::path_safety::canonical_repository;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::sync::{Mutex, OnceLock};

pub fn validate_registration(repository: impl AsRef<Path>) -> AppResult<()> {
    let repository = canonical_repository(repository)?;
    if let Ok(git_root) = git_toplevel(&repository) {
        ensure_same_root(&repository, &git_root)?;
    }
    Ok(())
}

pub fn status(repository: impl AsRef<Path>) -> AppResult<GitStatusResult> {
    let repository = canonical_git_root(repository)?;
    let output = run_git(&repository, &["status", "--porcelain=v1", "--branch"])?;
    let text = String::from_utf8_lossy(&output.stdout);
    let entries: Vec<String> = text
        .lines()
        .filter(|line| !line.starts_with("## ") && !line.trim().is_empty())
        .map(str::to_owned)
        .collect();
    Ok(GitStatusResult {
        dirty: !entries.is_empty(),
        entries,
    })
}

fn sync_lock() -> &'static Mutex<()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
}

pub fn sync_ff_only(
    repository: impl AsRef<Path>,
    remote: Option<&str>,
    branch: Option<&str>,
    fast_forward: bool,
) -> AppResult<GitSyncOutcome> {
    let _guard = sync_lock()
        .lock()
        .map_err(|_| AppError::Git("git synchronization lock is poisoned".into()))?;
    let repository = canonical_git_root(repository)?;
    let status_output = run_git(&repository, &["status", "--porcelain=v1", "--branch"])?;
    let status_text = String::from_utf8_lossy(&status_output.stdout);
    let dirty = status_text
        .lines()
        .any(|line| !line.starts_with("## ") && !line.trim().is_empty());

    let remote = remote.unwrap_or("origin");
    validate_ref_component(remote, "remote")?;
    let branch = match branch {
        Some(value) => value.to_string(),
        None => current_branch(&status_text)?,
    };
    validate_ref_component(&branch, "branch")?;

    let fetch = run_git(&repository, &["fetch", "--no-tags", "--", remote])?;
    let merge_target = format!("{remote}/{branch}");
    let (ahead, behind) = ahead_behind(&repository, &merge_target)?;
    let outcome = |status: GitSyncStatus, detail: String| GitSyncOutcome {
        status,
        ahead,
        behind,
        detail,
    };

    if dirty {
        return Ok(outcome(
            GitSyncStatus::Dirty,
            "working tree has uncommitted changes; merge skipped".into(),
        ));
    }
    if behind > 0 && ahead > 0 {
        return Ok(outcome(
            GitSyncStatus::Diverged,
            "local and remote histories have diverged; resolve manually".into(),
        ));
    }
    if behind > 0 {
        if fast_forward {
            let merge = run_git(&repository, &["merge", "--ff-only", "--", &merge_target])?;
            return Ok(outcome(
                GitSyncStatus::FastForwarded,
                combined_output(&merge),
            ));
        }
        return Ok(outcome(
            GitSyncStatus::HasUpdates,
            format!("remote has {behind} new commit(s)"),
        ));
    }
    if ahead > 0 {
        return Ok(outcome(
            GitSyncStatus::Ahead,
            format!("local is ahead of the remote by {ahead} commit(s)"),
        ));
    }
    let detail = combined_output(&fetch);
    Ok(outcome(
        GitSyncStatus::UpToDate,
        if detail.is_empty() {
            "already up to date".into()
        } else {
            detail
        },
    ))
}

fn ahead_behind(repository: &Path, merge_target: &str) -> AppResult<(u32, u32)> {
    let range = format!("HEAD...{merge_target}");
    let output = run_git(repository, &["rev-list", "--left-right", "--count", &range])?;
    let text = String::from_utf8_lossy(&output.stdout);
    let mut counts = text.split_whitespace();
    let parsed = counts
        .next()
        .and_then(|value| value.parse::<u32>().ok())
        .zip(counts.next().and_then(|value| value.parse::<u32>().ok()));
    parsed.ok_or_else(|| {
        AppError::Git(format!(
            "could not parse git rev-list counts: {}",
            text.trim()
        ))
    })
}

fn current_branch(status: &str) -> AppResult<String> {
    let header = status
        .lines()
        .find_map(|line| line.strip_prefix("## "))
        .ok_or_else(|| AppError::Git("git status did not report the current branch".into()))?;
    let local_status = header.strip_prefix("No commits yet on ").unwrap_or(header);
    let branch = local_status
        .split_once("...")
        .map_or(local_status, |(local, _)| local)
        .trim();
    if branch == "HEAD (no branch)" || branch.is_empty() {
        return Err(AppError::Git(
            "cannot sync a detached HEAD without an explicit branch".into(),
        ));
    }
    Ok(branch.to_string())
}

fn validate_ref_component(value: &str, label: &str) -> AppResult<()> {
    if value.is_empty()
        || value.starts_with('-')
        || value.contains("..")
        || value.contains("@{")
        || value.ends_with('.')
        || value.ends_with('/')
        || value.chars().any(|character| {
            character.is_control()
                || character.is_whitespace()
                || matches!(character, '~' | '^' | ':' | '?' | '*' | '[' | '\\')
        })
    {
        return Err(AppError::InvalidInput(format!(
            "invalid git {label}: {value}"
        )));
    }
    Ok(())
}

fn canonical_git_root(repository: impl AsRef<Path>) -> AppResult<PathBuf> {
    let repository = canonical_repository(repository)?;
    let git_root = git_toplevel(&repository)?;
    ensure_same_root(&repository, &git_root)?;
    Ok(repository)
}

fn git_toplevel(repository: &Path) -> AppResult<PathBuf> {
    let output = run_git(repository, &["rev-parse", "--show-toplevel"])?;
    let root = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if root.is_empty() {
        return Err(AppError::Git(
            "git rev-parse did not report a repository root".into(),
        ));
    }
    Path::new(&root)
        .canonicalize()
        .map_err(|error| AppError::Git(format!("could not resolve git repository root: {error}")))
}

fn ensure_same_root(repository: &Path, git_root: &Path) -> AppResult<()> {
    if repository != git_root {
        return Err(AppError::Git(format!(
            "path must be the git repository root: {}",
            repository.to_string_lossy()
        )));
    }
    Ok(())
}

fn run_git(repository: &Path, args: &[&str]) -> AppResult<Output> {
    match args {
        ["rev-parse", "--show-toplevel"]
        | ["status", "--porcelain=v1", "--branch"]
        | ["fetch", "--no-tags", "--", _]
        | ["merge", "--ff-only", "--", _] => {}
        ["rev-list", "--left-right", "--count", range] if range.starts_with("HEAD...") => {}
        _ => {
            return Err(AppError::Git(
                "production Git operation is not allowlisted".into(),
            ));
        }
    }
    let hooks_path = if cfg!(windows) { "NUL" } else { "/dev/null" };
    let mut command = Command::new("git");
    command
        .args([
            "-c",
            &format!("core.hooksPath={hooks_path}"),
            "-c",
            "core.fsmonitor=false",
        ])
        .args(args)
        .current_dir(repository);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    let output = command
        .output()
        .map_err(|error| AppError::Git(format!("could not launch git: {error}")))?;
    if !output.status.success() {
        let detail = combined_output(&output);
        return Err(AppError::Git(if detail.is_empty() {
            "git command failed without output".into()
        } else {
            detail
        }));
    }
    Ok(output)
}

fn combined_output(output: &Output) -> String {
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    match (stdout.is_empty(), stderr.is_empty()) {
        (false, false) => format!("{stdout}\n{stderr}"),
        (false, true) => stdout,
        (true, false) => stderr,
        (true, true) => String::new(),
    }
}
