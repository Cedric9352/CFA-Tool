use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use cfa_tool_lib::db::Database;
use cfa_tool_lib::models::AddRepositoryInput;
use tempfile::tempdir;

fn repository(database: &Database, path: &std::path::Path) -> i64 {
    database
        .add_repository(AddRepositoryInput {
            name: "attachments".into(),
            path: path.to_string_lossy().into_owned(),
        })
        .unwrap()
        .id
}

#[test]
fn reads_attachment_as_base64_and_rejects_non_attachments() {
    let directory = tempdir().unwrap();
    let png = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR";
    std::fs::write(directory.path().join("chart.png"), png).unwrap();
    std::fs::write(directory.path().join("note.md"), "# note").unwrap();
    std::fs::create_dir(directory.path().join("folder")).unwrap();
    let database = Database::in_memory().unwrap();
    let repository_id = repository(&database, directory.path());

    let attachment = database
        .read_attachment(repository_id, "chart.png")
        .unwrap();
    assert_eq!(attachment.mime, "image/png");
    assert_eq!(BASE64_STANDARD.decode(attachment.data_base64).unwrap(), png);
    assert!(database.read_attachment(repository_id, "note.md").is_err());
    assert!(database.read_attachment(repository_id, "folder").is_err());
    assert!(database
        .read_attachment(repository_id, "../outside.png")
        .is_err());
}

#[cfg(windows)]
#[test]
fn rejects_symlink_or_junction_that_escapes_repository() {
    use std::os::windows::fs::symlink_file;
    use std::process::Command;

    let directory = tempdir().unwrap();
    let outside = tempdir().unwrap();
    std::fs::write(outside.path().join("secret.bin"), b"secret").unwrap();
    let relative_path = if symlink_file(
        outside.path().join("secret.bin"),
        directory.path().join("escape.bin"),
    )
    .is_ok()
    {
        "escape.bin"
    } else {
        let junction = directory.path().join("escape-dir");
        let status = Command::new("cmd")
            .args([
                "/C",
                "mklink",
                "/J",
                &junction.to_string_lossy(),
                &outside.path().to_string_lossy(),
            ])
            .status()
            .unwrap();
        assert!(status.success(), "failed to create test junction");
        "escape-dir/secret.bin"
    };
    let database = Database::in_memory().unwrap();
    let repository_id = repository(&database, directory.path());
    assert!(database
        .read_attachment(repository_id, relative_path)
        .is_err());
}

fn png() -> &'static [u8] {
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
}

#[test]
fn resolve_attachment_prefers_the_document_directory() {
    let directory = tempdir().unwrap();
    std::fs::create_dir(directory.path().join("docs")).unwrap();
    std::fs::create_dir(directory.path().join("assets")).unwrap();
    std::fs::write(directory.path().join("docs/note.md"), "# note").unwrap();
    std::fs::write(directory.path().join("docs/pic.png"), png()).unwrap();
    std::fs::write(directory.path().join("assets/pic.png"), png()).unwrap();
    let database = Database::in_memory().unwrap();
    let repository_id = repository(&database, directory.path());

    let resolved = database
        .resolve_attachment(repository_id, "docs/note.md", "pic.png")
        .unwrap();
    assert_eq!(resolved, "docs/pic.png");

    let attachment = database.read_attachment(repository_id, &resolved).unwrap();
    assert_eq!(attachment.mime, "image/png");
}

#[test]
fn resolve_attachment_finds_a_unique_basename_anywhere_in_the_repository() {
    let directory = tempdir().unwrap();
    std::fs::create_dir(directory.path().join("docs")).unwrap();
    std::fs::create_dir_all(directory.path().join("deep/nested/assets")).unwrap();
    std::fs::write(directory.path().join("docs/note.md"), "# note").unwrap();
    std::fs::write(directory.path().join("deep/nested/assets/chart.png"), png()).unwrap();
    let database = Database::in_memory().unwrap();
    let repository_id = repository(&database, directory.path());

    let resolved = database
        .resolve_attachment(repository_id, "docs/note.md", "chart.png")
        .unwrap();
    assert_eq!(resolved, "deep/nested/assets/chart.png");
}

#[test]
fn resolve_attachment_rejects_ambiguous_and_missing_targets() {
    let directory = tempdir().unwrap();
    std::fs::create_dir(directory.path().join("docs")).unwrap();
    std::fs::create_dir(directory.path().join("a")).unwrap();
    std::fs::create_dir(directory.path().join("b")).unwrap();
    std::fs::write(directory.path().join("docs/note.md"), "# note").unwrap();
    std::fs::write(directory.path().join("a/dup.png"), png()).unwrap();
    std::fs::write(directory.path().join("b/dup.png"), png()).unwrap();
    let database = Database::in_memory().unwrap();
    let repository_id = repository(&database, directory.path());

    let ambiguous = database
        .resolve_attachment(repository_id, "docs/note.md", "dup.png")
        .expect_err("two files with the same name must be ambiguous");
    assert!(matches!(
        ambiguous,
        cfa_tool_lib::error::AppError::InvalidInput(_)
    ));

    let missing = database
        .resolve_attachment(repository_id, "docs/note.md", "missing.png")
        .expect_err("an unknown attachment name must be reported missing");
    assert!(matches!(
        missing,
        cfa_tool_lib::error::AppError::NotFound(_)
    ));
}

#[test]
fn resolve_attachment_rejects_traversal_in_target_and_document_path() {
    let directory = tempdir().unwrap();
    std::fs::write(directory.path().join("note.md"), "# note").unwrap();
    let database = Database::in_memory().unwrap();
    let repository_id = repository(&database, directory.path());

    for (document_path, target) in [
        ("note.md", "../outside.png"),
        ("note.md", "sub/pic.png"),
        ("note.md", "sub\\pic.png"),
        ("../note.md", "pic.png"),
    ] {
        assert!(
            database
                .resolve_attachment(repository_id, document_path, target)
                .is_err(),
            "{document_path} / {target} must be rejected"
        );
    }
}
