use crate::error::{AppError, AppResult};
use std::path::{Component, Path, PathBuf};

pub fn display_path(path: impl AsRef<Path>) -> String {
    strip_windows_verbatim_prefix(&path.as_ref().to_string_lossy())
}

pub fn strip_windows_verbatim_prefix(path: &str) -> String {
    if let Some(rest) = path.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = path.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        path.to_string()
    }
}

pub fn canonical_repository(path: impl AsRef<Path>) -> AppResult<PathBuf> {
    let path = path.as_ref();
    let canonical = path
        .canonicalize()
        .map_err(|error| AppError::UnsafePath(format!("{}: {error}", path.to_string_lossy())))?;
    if !canonical.is_dir() {
        return Err(AppError::UnsafePath(format!(
            "repository is not a directory: {}",
            canonical.to_string_lossy()
        )));
    }
    Ok(canonical)
}

pub fn safe_existing_path(
    root: impl AsRef<Path>,
    relative: impl AsRef<Path>,
) -> AppResult<PathBuf> {
    let root = canonical_repository(root)?;
    let relative = relative.as_ref();
    validate_relative(relative)?;
    let candidate = root.join(relative).canonicalize().map_err(|error| {
        AppError::UnsafePath(format!("{}: {error}", relative.to_string_lossy()))
    })?;
    if !candidate.starts_with(&root) {
        return Err(AppError::UnsafePath(format!(
            "path escapes repository: {}",
            relative.to_string_lossy()
        )));
    }
    Ok(candidate)
}

pub fn validate_relative(path: &Path) -> AppResult<()> {
    if path.as_os_str().is_empty() || path.is_absolute() {
        return Err(AppError::UnsafePath(format!(
            "path must be a non-empty relative path: {}",
            path.to_string_lossy()
        )));
    }
    for component in path.components() {
        match component {
            Component::Normal(_) | Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(AppError::UnsafePath(format!(
                    "path traversal is not allowed: {}",
                    path.to_string_lossy()
                )));
            }
        }
    }
    Ok(())
}

pub fn relative_slash_path(root: &Path, path: &Path) -> AppResult<String> {
    let relative = path.strip_prefix(root).map_err(|_| {
        AppError::UnsafePath(format!(
            "{} is outside {}",
            path.to_string_lossy(),
            root.to_string_lossy()
        ))
    })?;
    validate_relative(relative)?;
    Ok(relative.to_string_lossy().replace('\\', "/"))
}
