use cfa_tool_lib::{
    database_path, database_path_for, default_notes_path_for, portable_root, portable_root_for,
    RuntimePlatform, WINDOWS_DEFAULT_NOTES_PATH,
};
use tempfile::tempdir;

fn macos_executable(root: &std::path::Path) -> std::path::PathBuf {
    root.join("CFA Tool.app")
        .join("Contents")
        .join("MacOS")
        .join("cfa-tool")
}

#[test]
fn uses_app_data_without_portable_flag() {
    let executable_dir = tempdir().unwrap();
    let app_data = tempdir().unwrap();
    let executable = executable_dir.path().join("CFA-Tool.exe");

    assert_eq!(portable_root(&executable), None);
    assert_eq!(
        database_path(&executable, app_data.path()),
        app_data.path().join("cfa-tool.sqlite3")
    );
}

#[test]
fn windows_executable_uses_sibling_portable_data() {
    let executable_dir = tempdir().unwrap();
    let executable = executable_dir.path().join("CFA-Tool.exe");
    std::fs::write(executable_dir.path().join("portable.flag"), "").unwrap();

    assert_eq!(
        portable_root_for(&executable, RuntimePlatform::Windows),
        Some(executable_dir.path().into())
    );
    assert_eq!(
        database_path_for(
            &executable,
            std::path::Path::new("C:/app-data"),
            RuntimePlatform::Windows,
        ),
        executable_dir.path().join("data").join("cfa-tool.sqlite3")
    );
}

#[test]
fn macos_bundle_only_uses_flag_beside_the_app() {
    let root = tempdir().unwrap();
    let executable = macos_executable(root.path());
    std::fs::create_dir_all(executable.parent().unwrap()).unwrap();
    std::fs::write(root.path().join("portable.flag"), "").unwrap();

    assert_eq!(
        portable_root_for(&executable, RuntimePlatform::Macos),
        Some(root.path().into())
    );
    assert_eq!(
        database_path_for(
            &executable,
            std::path::Path::new("/Users/test/Library/Application Support"),
            RuntimePlatform::Macos,
        ),
        root.path().join("data").join("cfa-tool.sqlite3")
    );
}

#[test]
fn macos_bundle_ignores_flag_inside_the_app() {
    let root = tempdir().unwrap();
    let executable = macos_executable(root.path());
    std::fs::create_dir_all(executable.parent().unwrap()).unwrap();
    std::fs::write(root.path().join("CFA Tool.app").join("portable.flag"), "").unwrap();

    assert_eq!(portable_root_for(&executable, RuntimePlatform::Macos), None);
}

#[test]
fn macos_portable_mode_rejects_unexpected_bundle_or_executable_names() {
    let root = tempdir().unwrap();
    std::fs::write(root.path().join("portable.flag"), "").unwrap();
    let wrong_app = root
        .path()
        .join("Other.app")
        .join("Contents")
        .join("MacOS")
        .join("cfa-tool");
    let wrong_executable = root
        .path()
        .join("CFA Tool.app")
        .join("Contents")
        .join("MacOS")
        .join("other");

    assert_eq!(portable_root_for(&wrong_app, RuntimePlatform::Macos), None);
    assert_eq!(
        portable_root_for(&wrong_executable, RuntimePlatform::Macos),
        None
    );
}

#[test]
fn macos_portable_notes_default_requires_a_sibling_notes_directory() {
    let root = tempdir().unwrap();
    let executable = macos_executable(root.path());
    std::fs::create_dir_all(executable.parent().unwrap()).unwrap();
    std::fs::write(root.path().join("portable.flag"), "").unwrap();

    assert_eq!(
        default_notes_path_for(&executable, RuntimePlatform::Macos),
        ""
    );
    let notes = root.path().join("notes");
    std::fs::create_dir(&notes).unwrap();
    assert_eq!(
        default_notes_path_for(&executable, RuntimePlatform::Macos),
        notes.to_string_lossy()
    );
}

#[test]
fn windows_default_notes_path_is_unchanged() {
    let executable = std::path::Path::new("C:/portable/CFA-Tool.exe");
    assert_eq!(
        default_notes_path_for(executable, RuntimePlatform::Windows),
        WINDOWS_DEFAULT_NOTES_PATH
    );
}
