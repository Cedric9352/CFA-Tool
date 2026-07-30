use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("invalid input: {0}")]
    InvalidInput(String),
    #[error("unsafe path: {0}")]
    UnsafePath(String),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("repository has uncommitted changes")]
    GitDirty,
    #[error("git command failed: {0}")]
    Git(String),
    #[error("database error: {0}")]
    Database(#[from] rusqlite::Error),
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("directory walk error: {0}")]
    Walkdir(#[from] walkdir::Error),
    #[error("HTTP error: {0}")]
    Http(#[from] reqwest::Error),
    #[error("credential store error: {0}")]
    Keyring(#[from] keyring::Error),
    #[error("serialization error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("state transition is not allowed: {0}")]
    InvalidTransition(String),
    #[error("external service error: {0}")]
    ExternalService(String),
}

#[derive(Debug, Serialize)]
pub struct CommandError {
    pub code: &'static str,
    pub message: String,
}

impl From<AppError> for CommandError {
    fn from(value: AppError) -> Self {
        let code = match &value {
            AppError::InvalidInput(_) => "invalid_input",
            AppError::UnsafePath(_) => "unsafe_path",
            AppError::NotFound(_) => "not_found",
            AppError::GitDirty => "git_dirty",
            AppError::Git(_) => "git_error",
            AppError::Database(_) => "database_error",
            AppError::Io(_) | AppError::Walkdir(_) => "io_error",
            AppError::Http(_) => "http_error",
            AppError::Keyring(_) => "credential_error",
            AppError::Json(_) => "serialization_error",
            AppError::InvalidTransition(_) => "invalid_transition",
            AppError::ExternalService(_) => "external_service_error",
        };
        Self {
            code,
            message: value.to_string(),
        }
    }
}

pub type AppResult<T> = Result<T, AppError>;
pub type CommandResult<T> = Result<T, CommandError>;
