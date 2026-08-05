use cfa_tool_lib::path_safety::{safe_existing_path, validate_relative};
use std::path::Path;
use tempfile::tempdir;

#[test]
fn accepts_existing_file_inside_repository() {
    let directory = tempdir().unwrap();
    std::fs::create_dir(directory.path().join("nested")).unwrap();
    std::fs::write(directory.path().join("nested/note.md"), "safe").unwrap();

    let result = safe_existing_path(directory.path(), "nested/note.md").unwrap();
    assert!(result.ends_with(Path::new("nested/note.md")));
}

#[test]
fn rejects_absolute_and_parent_paths() {
    assert!(validate_relative(Path::new("../secret.md")).is_err());
    assert!(validate_relative(Path::new("nested/../../secret.md")).is_err());
    // `C:/secret.md` is a Windows drive-absolute path; on POSIX it is a
    // legal relative filename and must not be rejected.
    #[cfg(target_os = "windows")]
    assert!(validate_relative(Path::new("C:/secret.md")).is_err());
    assert!(validate_relative(Path::new("/secret.md")).is_err());
}
