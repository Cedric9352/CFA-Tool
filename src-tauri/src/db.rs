use crate::error::{AppError, AppResult};
use crate::models::{
    AddRepositoryInput, AnswerQuestionResult, AssistantHistoryEntry, AssistantRequestKind,
    AttachmentContent, AttemptResult, ChoiceQuestion, Citation, Correction, CorrectionAction,
    CorrectionState, CreateCorrectionInput, CreateHighlightInput, CreateQuestionInput,
    DailyFocusResult, DocumentContent, DocumentSummary, Formula, HighlightColor, HighlightIdInput,
    HighlightKind, IndexReport, NotesSource, QuizStats, Repository, SearchHit, SearchInput,
    UpdateHighlightColorInput, UserHighlight,
};
use crate::path_safety::{canonical_repository, display_path, relative_slash_path};
use crate::state_machine;
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use jieba_rs::Jieba;
use rusqlite::{params, Connection, OptionalExtension, Row, Transaction};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use walkdir::WalkDir;

pub struct Database {
    connection: Mutex<Connection>,
}

impl Database {
    pub fn open(path: impl AsRef<Path>) -> AppResult<Self> {
        let path = path.as_ref();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let connection = Connection::open(path)?;
        Self::from_connection(connection)
    }

    pub fn in_memory() -> AppResult<Self> {
        Self::from_connection(Connection::open_in_memory()?)
    }

    fn from_connection(mut connection: Connection) -> AppResult<Self> {
        connection.pragma_update(None, "foreign_keys", "ON")?;
        connection.pragma_update(None, "journal_mode", "WAL")?;
        migrate_schema(&mut connection)?;
        Ok(Self {
            connection: Mutex::new(connection),
        })
    }

    pub fn add_repository(&self, input: AddRepositoryInput) -> AppResult<Repository> {
        let name = input.name.trim();
        if name.is_empty() {
            return Err(AppError::InvalidInput(
                "repository name cannot be empty".into(),
            ));
        }
        let path = canonical_repository(input.path)?;
        crate::git::validate_registration(&path)?;
        let path = display_path(&path);
        let now = now_timestamp()?;
        let connection = self.lock()?;
        connection.execute(
            "INSERT INTO repositories (name, path, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)",
            params![name, path, now],
        )?;
        let id = connection.last_insert_rowid();
        Ok(Repository {
            id,
            name: name.to_string(),
            path,
            created_at: now,
            updated_at: now,
        })
    }

    pub fn list_repositories(&self) -> AppResult<Vec<Repository>> {
        let connection = self.lock()?;
        let mut statement = connection.prepare(
            "SELECT id, name, path, created_at, updated_at FROM repositories ORDER BY name, id",
        )?;
        let repositories = statement
            .query_map([], repository_from_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(repositories)
    }

    pub fn repository(&self, id: i64) -> AppResult<Repository> {
        let connection = self.lock()?;
        connection
            .query_row(
                "SELECT id, name, path, created_at, updated_at FROM repositories WHERE id = ?1",
                [id],
                repository_from_row,
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("repository {id}")))
    }

    pub fn remove_repository(&self, id: i64) -> AppResult<()> {
        let mut connection = self.lock()?;
        let transaction = connection.transaction()?;
        let exists = transaction
            .query_row("SELECT 1 FROM repositories WHERE id = ?1", [id], |_| Ok(()))
            .optional()?
            .is_some();
        if !exists {
            return Err(AppError::NotFound(format!("repository {id}")));
        }
        transaction.execute(
            "DELETE FROM document_fts WHERE document_id IN (SELECT id FROM documents WHERE repository_id = ?1)",
            [id],
        )?;
        transaction.execute("DELETE FROM repositories WHERE id = ?1", [id])?;
        transaction.commit()?;
        Ok(())
    }

    pub fn list_documents(&self, repository_id: i64) -> AppResult<Vec<DocumentSummary>> {
        self.repository(repository_id)?;
        let connection = self.lock()?;
        let mut statement = connection.prepare(
            "SELECT repository_id, relative_path, title FROM documents WHERE repository_id = ?1 ORDER BY relative_path",
        )?;
        let documents = statement
            .query_map([repository_id], |row| {
                Ok(DocumentSummary {
                    repository_id: row.get(0)?,
                    relative_path: row.get(1)?,
                    title: row.get(2)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(documents)
    }

    pub fn read_document(
        &self,
        repository_id: i64,
        relative_path: &str,
    ) -> AppResult<DocumentContent> {
        let repository = self.repository(repository_id)?;
        let root = canonical_repository(&repository.path)?;
        let path = crate::path_safety::safe_existing_path(&root, relative_path)?;
        if !path.is_file()
            || !path
                .extension()
                .and_then(|extension| extension.to_str())
                .is_some_and(|extension| extension.eq_ignore_ascii_case("md"))
        {
            return Err(AppError::UnsafePath(format!(
                "document must be an existing Markdown file: {relative_path}"
            )));
        }
        let normalized_path = relative_slash_path(&root, &path)?;
        let connection = self.lock()?;
        connection
            .query_row(
                "SELECT repository_id, relative_path, title, content, content_hash, mtime_ns FROM documents WHERE repository_id = ?1 AND relative_path = ?2",
                params![repository_id, normalized_path],
                |row| {
                    Ok(DocumentContent {
                        repository_id: row.get(0)?,
                        relative_path: row.get(1)?,
                        title: row.get(2)?,
                        content: row.get(3)?,
                        content_hash: row.get(4)?,
                        mtime_ns: row.get(5)?,
                    })
                },
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("indexed document {relative_path}")))
    }

    pub fn list_highlights(
        &self,
        repository_id: i64,
        relative_path: &str,
    ) -> AppResult<Vec<UserHighlight>> {
        self.repository(repository_id)?;
        validate_highlight_path(relative_path)?;
        let connection = self.lock()?;
        let mut statement = connection.prepare(
            "SELECT id, repository_id, relative_path, kind, color, exact_text, prefix, suffix,
                    start_offset, end_offset, source_hash, created_at, updated_at
             FROM highlights
             WHERE repository_id = ?1 AND relative_path = ?2
             ORDER BY start_offset, id",
        )?;
        let highlights = statement
            .query_map(
                params![repository_id, relative_path],
                user_highlight_from_row,
            )?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(highlights)
    }

    pub fn create_highlight(&self, input: CreateHighlightInput) -> AppResult<UserHighlight> {
        self.repository(input.repository_id)?;
        validate_highlight_path(&input.relative_path)?;
        validate_highlight_anchor(&input)?;
        let now = now_timestamp()?;
        let start_offset = i64::try_from(input.start_offset)
            .map_err(|_| AppError::InvalidInput("highlight start offset is too large".into()))?;
        let end_offset = i64::try_from(input.end_offset)
            .map_err(|_| AppError::InvalidInput("highlight end offset is too large".into()))?;
        let connection = self.lock()?;
        let document_exists = connection
            .query_row(
                "SELECT 1 FROM documents WHERE repository_id = ?1 AND relative_path = ?2",
                params![input.repository_id, input.relative_path],
                |_| Ok(()),
            )
            .optional()?
            .is_some();
        if !document_exists {
            return Err(AppError::NotFound(format!(
                "indexed document {}",
                input.relative_path
            )));
        }
        connection.execute(
            "INSERT INTO highlights
                (repository_id, relative_path, kind, color, exact_text, prefix, suffix,
                 start_offset, end_offset, source_hash, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)",
            params![
                input.repository_id,
                input.relative_path,
                input.kind.as_str(),
                input.color.as_str(),
                input.exact_text,
                input.prefix,
                input.suffix,
                start_offset,
                end_offset,
                input.source_hash,
                now,
            ],
        )?;
        Ok(UserHighlight {
            id: connection.last_insert_rowid(),
            repository_id: input.repository_id,
            relative_path: input.relative_path,
            kind: input.kind,
            color: input.color,
            exact_text: input.exact_text,
            prefix: input.prefix,
            suffix: input.suffix,
            start_offset: input.start_offset,
            end_offset: input.end_offset,
            source_hash: input.source_hash,
            created_at: now,
            updated_at: now,
        })
    }

    pub fn update_highlight_color(
        &self,
        input: UpdateHighlightColorInput,
    ) -> AppResult<UserHighlight> {
        let mut highlight = self.highlight(input.repository_id, input.highlight_id)?;
        let now = now_timestamp()?;
        let connection = self.lock()?;
        let changed = connection.execute(
            "UPDATE highlights SET color = ?1, updated_at = ?2
             WHERE id = ?3 AND repository_id = ?4",
            params![
                input.color.as_str(),
                now,
                input.highlight_id,
                input.repository_id
            ],
        )?;
        if changed != 1 {
            return Err(AppError::NotFound(format!(
                "highlight {}",
                input.highlight_id
            )));
        }
        highlight.color = input.color;
        highlight.updated_at = now;
        Ok(highlight)
    }

    pub fn delete_highlight(&self, input: HighlightIdInput) -> AppResult<()> {
        self.repository(input.repository_id)?;
        let connection = self.lock()?;
        let changed = connection.execute(
            "DELETE FROM highlights WHERE id = ?1 AND repository_id = ?2",
            params![input.highlight_id, input.repository_id],
        )?;
        if changed != 1 {
            return Err(AppError::NotFound(format!(
                "highlight {}",
                input.highlight_id
            )));
        }
        Ok(())
    }

    fn highlight(&self, repository_id: i64, id: i64) -> AppResult<UserHighlight> {
        let connection = self.lock()?;
        connection
            .query_row(
                "SELECT id, repository_id, relative_path, kind, color, exact_text, prefix, suffix,
                        start_offset, end_offset, source_hash, created_at, updated_at
                 FROM highlights WHERE id = ?1 AND repository_id = ?2",
                params![id, repository_id],
                user_highlight_from_row,
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("highlight {id}")))
    }

    pub fn read_attachment(
        &self,
        repository_id: i64,
        relative_path: &str,
    ) -> AppResult<AttachmentContent> {
        let repository = self.repository(repository_id)?;
        let root = canonical_repository(&repository.path)?;
        let path = crate::path_safety::safe_existing_path(&root, relative_path)?;
        if !path.is_file() {
            return Err(AppError::UnsafePath(format!(
                "attachment must be a regular file: {relative_path}"
            )));
        }
        if path
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| extension.eq_ignore_ascii_case("md"))
        {
            return Err(AppError::UnsafePath(
                "Markdown files must be read through read_document".into(),
            ));
        }
        let normalized_path = relative_slash_path(&root, &path)?;
        let bytes = fs::read(&path)?;
        let size = u64::try_from(bytes.len())
            .map_err(|_| AppError::InvalidInput("attachment is too large".into()))?;
        let mime = infer::get(&bytes)
            .map(|kind| kind.mime_type().to_string())
            .unwrap_or_else(|| "application/octet-stream".to_string());
        Ok(AttachmentContent {
            repository_id,
            relative_path: normalized_path,
            mime,
            data_base64: BASE64_STANDARD.encode(bytes),
            size,
        })
    }

    /// Resolve an embedded attachment target (a plain file name) to a
    /// repository-relative path: first next to the referencing document, then
    /// anywhere in the repository when exactly one file carries that name.
    pub fn resolve_attachment(
        &self,
        repository_id: i64,
        document_path: &str,
        target: &str,
    ) -> AppResult<String> {
        let repository = self.repository(repository_id)?;
        let root = canonical_repository(&repository.path)?;
        if Path::new(target).file_name().and_then(|name| name.to_str()) != Some(target) {
            return Err(AppError::UnsafePath(format!(
                "attachment target must be a plain file name: {target}"
            )));
        }
        crate::path_safety::validate_relative(Path::new(document_path))?;

        let local = Path::new(document_path)
            .parent()
            .map_or_else(|| PathBuf::from(target), |parent| parent.join(target));
        if let Ok(path) = crate::path_safety::safe_existing_path(&root, &local) {
            if path.is_file() {
                return relative_slash_path(&root, &path);
            }
        }

        let mut matches = Vec::new();
        for entry in WalkDir::new(&root).follow_links(false) {
            let entry = entry?;
            if entry.file_type().is_symlink() || !entry.file_type().is_file() {
                continue;
            }
            let path = entry.path();
            if path
                .components()
                .any(|component| component.as_os_str() == ".git")
            {
                continue;
            }
            if entry.file_name().to_str() == Some(target) {
                matches.push(path.to_path_buf());
            }
        }
        match matches.len() {
            0 => Err(AppError::NotFound(format!(
                "no attachment named {target} in the repository"
            ))),
            1 => relative_slash_path(&root, &matches[0]),
            _ => Err(AppError::InvalidInput(format!(
                "attachment name {target} is ambiguous: {} matches",
                matches.len()
            ))),
        }
    }

    pub fn index_repository(&self, repository_id: i64) -> AppResult<IndexReport> {
        let repository = self.repository(repository_id)?;
        let root = canonical_repository(&repository.path)?;
        let mut files = Vec::new();
        for entry in WalkDir::new(&root).follow_links(false) {
            let entry = entry?;
            if entry.file_type().is_symlink() || !entry.file_type().is_file() {
                continue;
            }
            let path = entry.path();
            if path
                .extension()
                .and_then(|extension| extension.to_str())
                .is_some_and(|extension| extension.eq_ignore_ascii_case("md"))
            {
                files.push(path.to_path_buf());
            }
        }
        files.sort();

        let mut connection = self.lock()?;
        let transaction = connection.transaction()?;
        let existing = load_document_metadata(&transaction, repository_id)?;
        let mut seen = HashSet::new();
        let jieba = Jieba::new();
        let mut report = IndexReport {
            scanned: files.len(),
            added: 0,
            updated: 0,
            unchanged: 0,
            deleted: 0,
        };

        for path in files {
            let relative_path = relative_slash_path(&root, &path)?;
            seen.insert(relative_path.clone());
            let metadata = fs::metadata(&path)?;
            let mtime_ns = system_time_nanos(metadata.modified()?)?;
            let size = i64::try_from(metadata.len())
                .map_err(|_| AppError::InvalidInput("document is too large".into()))?;
            let bytes = fs::read(&path)?;
            let hash = format!("{:x}", Sha256::digest(&bytes));
            if let Some(document) = existing.get(&relative_path) {
                if document.hash == hash {
                    transaction.execute(
                        "UPDATE documents SET mtime_ns = ?1, size = ?2, indexed_at = ?3 WHERE id = ?4",
                        params![mtime_ns, size, now_timestamp()?, document.id],
                    )?;
                    report.unchanged += 1;
                    continue;
                }
            }
            let content = String::from_utf8(bytes).map_err(|_| {
                AppError::InvalidInput(format!("document is not UTF-8: {relative_path}"))
            })?;
            let title = extract_title(&content, &relative_path);
            let chunks = split_search_chunks(&content);
            let now = now_timestamp()?;
            match existing.get(&relative_path) {
                Some(document) => {
                    transaction.execute(
                        "UPDATE documents SET title = ?1, content = ?2, content_hash = ?3, mtime_ns = ?4, size = ?5, indexed_at = ?6 WHERE id = ?7",
                        params![title, content, hash, mtime_ns, size, now, document.id],
                    )?;
                    replace_fts(&transaction, &jieba, document.id, &title, &chunks)?;
                    report.updated += 1;
                }
                None => {
                    transaction.execute(
                        "INSERT INTO documents (repository_id, relative_path, title, content, content_hash, mtime_ns, size, indexed_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                        params![repository_id, relative_path, title, content, hash, mtime_ns, size, now],
                    )?;
                    let document_id = transaction.last_insert_rowid();
                    replace_fts(&transaction, &jieba, document_id, &title, &chunks)?;
                    report.added += 1;
                }
            }
        }

        for (relative_path, document) in &existing {
            if !seen.contains(relative_path) {
                transaction.execute(
                    "DELETE FROM document_fts WHERE document_id = ?1",
                    [document.id],
                )?;
                transaction.execute("DELETE FROM documents WHERE id = ?1", [document.id])?;
                report.deleted += 1;
            }
        }
        reconcile_formulas(&transaction, repository_id)?;
        transaction.execute(
            "UPDATE repositories SET updated_at = ?1 WHERE id = ?2",
            params![now_timestamp()?, repository_id],
        )?;
        transaction.commit()?;
        Ok(report)
    }

    pub fn search(&self, input: SearchInput) -> AppResult<Vec<SearchHit>> {
        let query = input.query.trim();
        if query.is_empty() {
            return Err(AppError::InvalidInput(
                "search query cannot be empty".into(),
            ));
        }
        let limit = i64::from(input.limit.unwrap_or(20).clamp(1, 100));
        let fts_query = build_fts_query(query)?;
        let connection = self.lock()?;
        let sql = if input.repository_id.is_some() {
            SEARCH_SQL_WITH_REPOSITORY
        } else {
            SEARCH_SQL
        };
        let mut statement = connection.prepare(sql)?;
        let map_row = |row: &Row<'_>| {
            Ok(SearchHit {
                document_id: row.get(0)?,
                repository_id: row.get(1)?,
                relative_path: row.get(2)?,
                title: row.get(3)?,
                heading: row.get(4)?,
                block_id: row.get(5)?,
                excerpt: row.get(6)?,
                score: row.get(7)?,
            })
        };
        let hits = if let Some(repository_id) = input.repository_id {
            statement
                .query_map(params![fts_query, repository_id, limit], map_row)?
                .collect::<Result<Vec<_>, _>>()?
        } else {
            statement
                .query_map(params![fts_query, limit], map_row)?
                .collect::<Result<Vec<_>, _>>()?
        };
        Ok(hits)
    }

    pub fn retrieve_sources(
        &self,
        repository_id: i64,
        query: &str,
        limit: u32,
    ) -> AppResult<Vec<NotesSource>> {
        self.repository(repository_id)?;
        let query = query.trim();
        if query.is_empty() {
            return Err(AppError::InvalidInput("question cannot be empty".into()));
        }
        let fts_query = build_fts_query_with_joiner(query, " OR ")?;
        let connection = self.lock()?;
        let mut statement = connection.prepare(
            "SELECT d.relative_path, NULLIF(document_fts.heading, ''), NULLIF(document_fts.block_id, ''), document_fts.body
             FROM document_fts
             JOIN documents d ON d.id = document_fts.document_id
             WHERE document_fts MATCH ?1 AND d.repository_id = ?2
             ORDER BY bm25(document_fts, 0.0, 2.0, 0.0, 4.0, 1.0), d.relative_path
             LIMIT ?3",
        )?;
        let sources = statement
            .query_map(
                params![fts_query, repository_id, i64::from(limit.clamp(1, 12))],
                |row| {
                    let content: String = row.get(3)?;
                    Ok(NotesSource {
                        citation: Citation {
                            path: row.get(0)?,
                            heading: row.get(1)?,
                            block_id: row.get(2)?,
                        },
                        content: truncate_chars(&content, 2_000),
                    })
                },
            )?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(sources)
    }

    pub fn save_assistant_history(
        &self,
        repository_id: i64,
        kind: AssistantRequestKind,
        question_text: &str,
        image_count: u32,
        result: &AnswerQuestionResult,
    ) -> AppResult<AssistantHistoryEntry> {
        self.repository(repository_id)?;
        let question_text = question_text.trim();
        if question_text.is_empty() {
            return Err(AppError::InvalidInput(
                "assistant history question cannot be empty".into(),
            ));
        }
        let kind_value = match kind {
            AssistantRequestKind::Question => "question",
            AssistantRequestKind::Exercise => "exercise",
        };
        let created_at = now_timestamp()?;
        let connection = self.lock()?;
        connection.execute(
            "INSERT INTO assistant_history (repository_id, kind, question_text, image_count, result_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                repository_id,
                kind_value,
                question_text,
                i64::from(image_count),
                serde_json::to_string(result)?,
                created_at,
            ],
        )?;
        Ok(AssistantHistoryEntry {
            id: connection.last_insert_rowid(),
            repository_id,
            kind,
            question_text: question_text.to_string(),
            image_count,
            result: result.clone(),
            created_at,
        })
    }

    pub fn list_assistant_history(
        &self,
        repository_id: i64,
        limit: u32,
    ) -> AppResult<Vec<AssistantHistoryEntry>> {
        self.repository(repository_id)?;
        let connection = self.lock()?;
        let mut statement = connection.prepare(
            "SELECT id, repository_id, kind, question_text, image_count, result_json, created_at
             FROM assistant_history WHERE repository_id = ?1 ORDER BY created_at DESC, id DESC LIMIT ?2",
        )?;
        let entries = statement
            .query_map(
                params![repository_id, i64::from(limit.clamp(1, 500))],
                assistant_history_from_row,
            )?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(entries)
    }

    pub fn daily_focus_sources(
        &self,
        repository_id: i64,
        scope: &str,
        limit: u32,
    ) -> AppResult<Vec<NotesSource>> {
        let scope = validate_scope(scope)?;
        let history = self.list_daily_focus(repository_id, scope, 365)?;
        let mut last_used_by_path = HashMap::new();
        for result in &history {
            for item in &result.items {
                for citation in &item.citations {
                    last_used_by_path
                        .entry(citation.path.clone())
                        .and_modify(|date: &mut String| {
                            if result.date > *date {
                                *date = result.date.clone();
                            }
                        })
                        .or_insert_with(|| result.date.clone());
                }
            }
        }

        let connection = self.lock()?;
        let mut statement = connection.prepare(
            "SELECT relative_path, title, substr(content, 1, 1200) FROM documents
             WHERE repository_id = ?1 AND substr(relative_path, 1, length(?2) + 1) = ?2 || '/'
             ORDER BY relative_path",
        )?;
        let mut sources = statement
            .query_map(params![repository_id, scope], |row| {
                let title: String = row.get(1)?;
                Ok(NotesSource {
                    citation: Citation {
                        path: row.get(0)?,
                        heading: Some(title),
                        block_id: None,
                    },
                    content: row.get(2)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        sources.sort_by(|left, right| {
            match (
                last_used_by_path.get(&left.citation.path),
                last_used_by_path.get(&right.citation.path),
            ) {
                (None, None) => left.citation.path.cmp(&right.citation.path),
                (None, Some(_)) => std::cmp::Ordering::Less,
                (Some(_), None) => std::cmp::Ordering::Greater,
                (Some(left_date), Some(right_date)) => left_date
                    .cmp(right_date)
                    .then_with(|| left.citation.path.cmp(&right.citation.path)),
            }
        });
        sources.truncate(limit.clamp(1, 50) as usize);
        Ok(sources)
    }

    pub fn current_date(&self) -> AppResult<String> {
        let connection = self.lock()?;
        Ok(connection.query_row("SELECT date('now', 'localtime')", [], |row| row.get(0))?)
    }

    pub fn get_daily_focus(
        &self,
        repository_id: i64,
        scope: &str,
        date: &str,
    ) -> AppResult<Option<DailyFocusResult>> {
        self.repository(repository_id)?;
        let scope = validate_scope(scope)?;
        let connection = self.lock()?;
        let json = connection
            .query_row(
                "SELECT items_json FROM daily_focus WHERE repository_id = ?1 AND scope = ?2 AND date = ?3",
                params![repository_id, scope, date],
                |row| row.get::<_, String>(0),
            )
            .optional()?;
        json.map(|value| serde_json::from_str(&value).map_err(AppError::from))
            .transpose()
    }

    pub fn save_daily_focus(
        &self,
        repository_id: i64,
        scope: &str,
        result: &DailyFocusResult,
    ) -> AppResult<()> {
        self.repository(repository_id)?;
        let scope = validate_scope(scope)?;
        let connection = self.lock()?;
        connection.execute(
            "INSERT INTO daily_focus (repository_id, scope, date, items_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(repository_id, scope, date) DO UPDATE SET items_json = excluded.items_json, created_at = excluded.created_at",
            params![
                repository_id,
                scope,
                result.date,
                serde_json::to_string(result)?,
                now_timestamp()?
            ],
        )?;
        Ok(())
    }

    pub fn list_daily_focus(
        &self,
        repository_id: i64,
        scope: &str,
        limit: u32,
    ) -> AppResult<Vec<DailyFocusResult>> {
        self.repository(repository_id)?;
        let scope = validate_scope(scope)?;
        let connection = self.lock()?;
        let mut statement = connection.prepare(
            "SELECT items_json FROM daily_focus WHERE repository_id = ?1 AND scope = ?2 ORDER BY date DESC LIMIT ?3",
        )?;
        let results = statement
            .query_map(
                params![repository_id, scope, i64::from(limit.clamp(1, 365))],
                |row| {
                    let json: String = row.get(0)?;
                    json_from_sql(&json)
                },
            )?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(results)
    }

    pub fn list_formulas(&self, repository_id: i64, scope: &str) -> AppResult<Vec<Formula>> {
        self.repository(repository_id)?;
        let scope = validate_scope(scope)?;
        let connection = self.lock()?;
        let mut statement = connection.prepare(
            "SELECT id, repository_id, relative_path, heading, marker_index, source_markdown, source_hash,
                    ai_markdown, ai_model, enriched_at, created_at, updated_at
             FROM formulas
             WHERE repository_id = ?1 AND substr(relative_path, 1, length(?2) + 1) = ?2 || '/'
             ORDER BY relative_path, marker_index",
        )?;
        let formulas = statement
            .query_map(params![repository_id, scope], formula_from_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(formulas)
    }

    /// Formulas that still need an AI-enriched explanation.
    pub fn pending_formulas(&self, repository_id: i64, scope: &str) -> AppResult<Vec<Formula>> {
        self.repository(repository_id)?;
        let scope = validate_scope(scope)?;
        let connection = self.lock()?;
        let mut statement = connection.prepare(
            "SELECT id, repository_id, relative_path, heading, marker_index, source_markdown, source_hash,
                    ai_markdown, ai_model, enriched_at, created_at, updated_at
             FROM formulas
             WHERE repository_id = ?1 AND substr(relative_path, 1, length(?2) + 1) = ?2 || '/'
                   AND ai_markdown IS NULL
             ORDER BY relative_path, marker_index",
        )?;
        let formulas = statement
            .query_map(params![repository_id, scope], formula_from_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(formulas)
    }

    pub fn save_formula_ai(
        &self,
        repository_id: i64,
        scope: &str,
        formula_id: i64,
        markdown: &str,
        model: &str,
    ) -> AppResult<()> {
        self.repository(repository_id)?;
        let scope = validate_scope(scope)?;
        if markdown.trim().is_empty() {
            return Err(AppError::InvalidInput(
                "formula AI markdown cannot be empty".into(),
            ));
        }
        let now = now_timestamp()?;
        let connection = self.lock()?;
        let changed = connection.execute(
            "UPDATE formulas SET ai_markdown = ?1, ai_model = ?2, enriched_at = ?3, updated_at = ?3
             WHERE id = ?4 AND repository_id = ?5
                   AND substr(relative_path, 1, length(?6) + 1) = ?6 || '/'",
            params![markdown, model, now, formula_id, repository_id, scope],
        )?;
        if changed != 1 {
            return Err(AppError::NotFound(format!("formula {formula_id}")));
        }
        Ok(())
    }

    pub fn create_correction(&self, input: CreateCorrectionInput) -> AppResult<Correction> {
        self.repository(input.repository_id)?;
        validate_citation(&input.citation)?;
        if input.original_text.trim().is_empty()
            || input.replacement_text.trim().is_empty()
            || input.reason.trim().is_empty()
        {
            return Err(AppError::InvalidInput(
                "correction text and reason cannot be empty".into(),
            ));
        }
        let now = now_timestamp()?;
        let citation_json = serde_json::to_string(&input.citation)?;
        let connection = self.lock()?;
        connection.execute(
            "INSERT INTO corrections (repository_id, citation_json, original_text, replacement_text, reason, state, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 'open', ?6, ?6)",
            params![input.repository_id, citation_json, input.original_text, input.replacement_text, input.reason, now],
        )?;
        Ok(Correction {
            id: connection.last_insert_rowid(),
            repository_id: input.repository_id,
            citation: input.citation,
            original_text: input.original_text,
            replacement_text: input.replacement_text,
            reason: input.reason,
            state: CorrectionState::Open,
            created_at: now,
            updated_at: now,
        })
    }

    pub fn transition_correction(
        &self,
        correction_id: i64,
        action: CorrectionAction,
    ) -> AppResult<Correction> {
        let mut correction = self.correction(correction_id)?;
        let next = state_machine::transition(&correction.state, &action)?;
        let now = now_timestamp()?;
        let connection = self.lock()?;
        let changed = connection.execute(
            "UPDATE corrections SET state = ?1, updated_at = ?2 WHERE id = ?3 AND state = ?4",
            params![next.as_str(), now, correction_id, correction.state.as_str()],
        )?;
        if changed != 1 {
            return Err(AppError::InvalidTransition(
                "correction state changed concurrently".into(),
            ));
        }
        correction.state = next;
        correction.updated_at = now;
        Ok(correction)
    }

    pub fn correction(&self, id: i64) -> AppResult<Correction> {
        let connection = self.lock()?;
        connection
            .query_row(
                "SELECT id, repository_id, citation_json, original_text, replacement_text, reason, state, created_at, updated_at FROM corrections WHERE id = ?1",
                [id], correction_from_row,
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("correction {id}")))
    }

    pub fn list_corrections(
        &self,
        repository_id: Option<i64>,
        status: Option<CorrectionState>,
    ) -> AppResult<Vec<Correction>> {
        let connection = self.lock()?;
        let base = "SELECT id, repository_id, citation_json, original_text, replacement_text, reason, state, created_at, updated_at FROM corrections";
        let order = " ORDER BY updated_at DESC, id DESC";
        let (sql, repository_value, status_value) = match (repository_id, status.as_ref()) {
            (Some(repository_id), Some(status)) => (
                format!("{base} WHERE repository_id = ?1 AND state = ?2{order}"),
                Some(repository_id),
                Some(status.as_str()),
            ),
            (Some(repository_id), None) => (
                format!("{base} WHERE repository_id = ?1{order}"),
                Some(repository_id),
                None,
            ),
            (None, Some(status)) => (
                format!("{base} WHERE state = ?1{order}"),
                None,
                Some(status.as_str()),
            ),
            (None, None) => (format!("{base}{order}"), None, None),
        };
        let mut statement = connection.prepare(&sql)?;
        let corrections = match (repository_value, status_value) {
            (Some(repository_id), Some(status)) => statement
                .query_map(params![repository_id, status], correction_from_row)?
                .collect::<Result<Vec<_>, _>>()?,
            (Some(repository_id), None) => statement
                .query_map([repository_id], correction_from_row)?
                .collect::<Result<Vec<_>, _>>()?,
            (None, Some(status)) => statement
                .query_map([status], correction_from_row)?
                .collect::<Result<Vec<_>, _>>()?,
            (None, None) => statement
                .query_map([], correction_from_row)?
                .collect::<Result<Vec<_>, _>>()?,
        };
        Ok(corrections)
    }

    pub fn create_question(&self, input: CreateQuestionInput) -> AppResult<ChoiceQuestion> {
        validate_citation(&input.citation)?;
        if input.prompt.trim().is_empty() || input.explanation.trim().is_empty() {
            return Err(AppError::InvalidInput(
                "question prompt and explanation cannot be empty".into(),
            ));
        }
        if input.choices.len() < 2 || input.choices.iter().any(|choice| choice.trim().is_empty()) {
            return Err(AppError::InvalidInput(
                "a question needs at least two non-empty choices".into(),
            ));
        }
        if input.correct_index >= input.choices.len() {
            return Err(AppError::InvalidInput(
                "correct choice index is out of range".into(),
            ));
        }
        let now = now_timestamp()?;
        let choices_json = serde_json::to_string(&input.choices)?;
        let citation_json = serde_json::to_string(&input.citation)?;
        let correct_index = i64::try_from(input.correct_index)
            .map_err(|_| AppError::InvalidInput("correct index is too large".into()))?;
        let connection = self.lock()?;
        connection.execute(
            "INSERT INTO questions (prompt, choices_json, correct_index, explanation, citation_json, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![input.prompt, choices_json, correct_index, input.explanation, citation_json, now],
        )?;
        Ok(ChoiceQuestion {
            id: connection.last_insert_rowid(),
            prompt: input.prompt,
            choices: input.choices,
            correct_index: input.correct_index,
            explanation: input.explanation,
            citation: input.citation,
            created_at: now,
        })
    }

    pub fn list_questions(&self) -> AppResult<Vec<ChoiceQuestion>> {
        let connection = self.lock()?;
        let mut statement = connection.prepare(
            "SELECT id, prompt, choices_json, correct_index, explanation, citation_json, created_at FROM questions ORDER BY id",
        )?;
        let questions = statement
            .query_map([], question_from_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(questions)
    }

    pub fn submit_attempt(
        &self,
        question_id: i64,
        selected_index: usize,
    ) -> AppResult<AttemptResult> {
        let connection = self.lock()?;
        let (choice_count, correct_index): (usize, usize) = connection
            .query_row(
                "SELECT choices_json, correct_index FROM questions WHERE id = ?1",
                [question_id],
                |row| {
                    let choices_json: String = row.get(0)?;
                    let choices: Vec<String> =
                        serde_json::from_str(&choices_json).map_err(|error| {
                            rusqlite::Error::FromSqlConversionFailure(
                                choices_json.len(),
                                rusqlite::types::Type::Text,
                                Box::new(error),
                            )
                        })?;
                    let correct: i64 = row.get(1)?;
                    let correct = usize::try_from(correct).map_err(|error| {
                        rusqlite::Error::FromSqlConversionFailure(
                            0,
                            rusqlite::types::Type::Integer,
                            Box::new(error),
                        )
                    })?;
                    Ok((choices.len(), correct))
                },
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("question {question_id}")))?;
        if selected_index >= choice_count {
            return Err(AppError::InvalidInput(
                "selected choice index is out of range".into(),
            ));
        }
        let attempted_at = now_timestamp()?;
        let is_correct = selected_index == correct_index;
        let selected_index_i64 = i64::try_from(selected_index)
            .map_err(|_| AppError::InvalidInput("selected index is too large".into()))?;
        connection.execute(
            "INSERT INTO attempts (question_id, selected_index, is_correct, attempted_at) VALUES (?1, ?2, ?3, ?4)",
            params![question_id, selected_index_i64, is_correct, attempted_at],
        )?;
        Ok(AttemptResult {
            attempt_id: connection.last_insert_rowid(),
            question_id,
            selected_index,
            correct_index,
            is_correct,
            attempted_at,
        })
    }

    pub fn quiz_stats(&self) -> AppResult<QuizStats> {
        let connection = self.lock()?;
        let (total, correct, questions): (i64, i64, i64) = connection.query_row(
            "SELECT COUNT(*), COALESCE(SUM(CASE WHEN is_correct THEN 1 ELSE 0 END), 0), COUNT(DISTINCT question_id) FROM attempts",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )?;
        let total_attempts = u64::try_from(total).unwrap_or_default();
        let correct_attempts = u64::try_from(correct).unwrap_or_default();
        Ok(QuizStats {
            total_attempts,
            correct_attempts,
            accuracy: if total_attempts == 0 {
                0.0
            } else {
                correct_attempts as f64 / total_attempts as f64
            },
            attempted_questions: u64::try_from(questions).unwrap_or_default(),
        })
    }

    fn lock(&self) -> AppResult<std::sync::MutexGuard<'_, Connection>> {
        self.connection
            .lock()
            .map_err(|_| AppError::Database(rusqlite::Error::InvalidQuery))
    }
}

/// Rebuild the marked-formula index for a repository after its documents were
/// re-indexed. AI enrichment is preserved per (relative_path, source_hash);
/// entries whose source changed lose it.
fn reconcile_formulas(transaction: &Transaction<'_>, repository_id: i64) -> AppResult<()> {
    let preserved = {
        let mut statement = transaction.prepare(
            "SELECT relative_path, source_hash, ai_markdown, ai_model, enriched_at
             FROM formulas WHERE repository_id = ?1 AND ai_markdown IS NOT NULL",
        )?;
        let rows =
            statement
                .query_map([repository_id], |row| {
                    Ok((
                        (row.get::<_, String>(0)?, row.get::<_, String>(1)?),
                        (
                            row.get::<_, Option<String>>(2)?,
                            row.get::<_, Option<String>>(3)?,
                            row.get::<_, Option<i64>>(4)?,
                        ),
                    ))
                })?
                .collect::<Result<
                    HashMap<(String, String), (Option<String>, Option<String>, Option<i64>)>,
                    _,
                >>()?;
        rows
    };
    transaction.execute(
        "DELETE FROM formulas WHERE repository_id = ?1",
        [repository_id],
    )?;
    let documents = {
        let mut statement = transaction
            .prepare("SELECT relative_path, content FROM documents WHERE repository_id = ?1")?;
        let rows = statement
            .query_map([repository_id], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    let now = now_timestamp()?;
    for (relative_path, content) in documents {
        for formula in crate::formulas::extract_marked_formulas(&content) {
            let key = (relative_path.clone(), formula.source_hash.clone());
            let (ai_markdown, ai_model, enriched_at) =
                preserved.get(&key).cloned().unwrap_or((None, None, None));
            let marker_index = i64::try_from(formula.marker_index)
                .map_err(|_| AppError::InvalidInput("formula marker index is too large".into()))?;
            transaction.execute(
                "INSERT INTO formulas (repository_id, relative_path, heading, marker_index, source_markdown, source_hash,
                                       ai_markdown, ai_model, enriched_at, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)",
                params![
                    repository_id,
                    relative_path,
                    formula.heading,
                    marker_index,
                    formula.source_markdown,
                    formula.source_hash,
                    ai_markdown,
                    ai_model,
                    enriched_at,
                    now
                ],
            )?;
        }
    }
    Ok(())
}

fn user_highlight_from_row(row: &Row<'_>) -> rusqlite::Result<UserHighlight> {
    let kind: String = row.get(3)?;
    let kind = HighlightKind::try_from(kind.as_str()).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(
            3,
            rusqlite::types::Type::Text,
            Box::new(std::io::Error::new(std::io::ErrorKind::InvalidData, error)),
        )
    })?;
    let color: String = row.get(4)?;
    let color = HighlightColor::try_from(color.as_str()).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(
            4,
            rusqlite::types::Type::Text,
            Box::new(std::io::Error::new(std::io::ErrorKind::InvalidData, error)),
        )
    })?;
    let start_offset = row.get::<_, i64>(8)?;
    let end_offset = row.get::<_, i64>(9)?;
    Ok(UserHighlight {
        id: row.get(0)?,
        repository_id: row.get(1)?,
        relative_path: row.get(2)?,
        kind,
        color,
        exact_text: row.get(5)?,
        prefix: row.get(6)?,
        suffix: row.get(7)?,
        start_offset: usize::try_from(start_offset).map_err(|error| {
            rusqlite::Error::FromSqlConversionFailure(
                8,
                rusqlite::types::Type::Integer,
                Box::new(error),
            )
        })?,
        end_offset: usize::try_from(end_offset).map_err(|error| {
            rusqlite::Error::FromSqlConversionFailure(
                9,
                rusqlite::types::Type::Integer,
                Box::new(error),
            )
        })?,
        source_hash: row.get(10)?,
        created_at: row.get(11)?,
        updated_at: row.get(12)?,
    })
}

fn validate_highlight_path(relative_path: &str) -> AppResult<()> {
    let path = relative_path.trim();
    if path.is_empty() || path != relative_path {
        return Err(AppError::InvalidInput(
            "highlight document path cannot be empty or padded".into(),
        ));
    }
    let path = Path::new(relative_path);
    if path.is_absolute()
        || path.components().any(|component| {
            matches!(
                component,
                std::path::Component::ParentDir | std::path::Component::RootDir
            )
        })
    {
        return Err(AppError::UnsafePath(
            "highlight document path must stay inside the repository".into(),
        ));
    }
    Ok(())
}

fn validate_highlight_anchor(input: &CreateHighlightInput) -> AppResult<()> {
    const MAX_EXACT_CHARS: usize = 10_000;
    const MAX_CONTEXT_CHARS: usize = 512;
    if input.exact_text.trim().is_empty() {
        return Err(AppError::InvalidInput(
            "highlight text cannot be empty".into(),
        ));
    }
    if input.exact_text.chars().count() > MAX_EXACT_CHARS
        || input.prefix.chars().count() > MAX_CONTEXT_CHARS
        || input.suffix.chars().count() > MAX_CONTEXT_CHARS
    {
        return Err(AppError::InvalidInput(
            "highlight text or context is too long".into(),
        ));
    }
    if input.end_offset <= input.start_offset {
        return Err(AppError::InvalidInput(
            "highlight end offset must follow its start offset".into(),
        ));
    }
    if input.source_hash.trim().is_empty() {
        return Err(AppError::InvalidInput(
            "highlight source hash cannot be empty".into(),
        ));
    }
    Ok(())
}

fn formula_from_row(row: &Row<'_>) -> rusqlite::Result<Formula> {
    Ok(Formula {
        id: row.get(0)?,
        repository_id: row.get(1)?,
        relative_path: row.get(2)?,
        heading: row.get(3)?,
        marker_index: row.get(4)?,
        source_markdown: row.get(5)?,
        source_hash: row.get(6)?,
        ai_markdown: row.get(7)?,
        ai_model: row.get(8)?,
        enriched_at: row.get(9)?,
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
    })
}

fn load_document_metadata(
    transaction: &Transaction<'_>,
    repository_id: i64,
) -> AppResult<HashMap<String, DocumentMetadata>> {
    let mut statement = transaction.prepare(
        "SELECT id, relative_path, content_hash FROM documents WHERE repository_id = ?1",
    )?;
    let entries = statement.query_map([repository_id], |row| {
        Ok((
            row.get::<_, String>(1)?,
            DocumentMetadata {
                id: row.get(0)?,
                hash: row.get(2)?,
            },
        ))
    })?;
    Ok(entries.collect::<Result<HashMap<_, _>, _>>()?)
}

fn replace_fts(
    transaction: &Transaction<'_>,
    jieba: &Jieba,
    document_id: i64,
    title: &str,
    chunks: &[SearchChunk],
) -> AppResult<()> {
    transaction.execute(
        "DELETE FROM document_fts WHERE document_id = ?1",
        [document_id],
    )?;
    for chunk in chunks {
        let body = prepare_search_text(jieba, &chunk.body);
        transaction.execute(
            "INSERT INTO document_fts (document_id, heading, block_id, title, body) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![document_id, chunk.heading, chunk.block_id, title, body],
        )?;
    }
    Ok(())
}

fn prepare_search_text(jieba: &Jieba, content: &str) -> String {
    let tokens = jieba.cut(content, false).join(" ");
    format!("{content}\n{tokens}")
}

fn split_search_chunks(content: &str) -> Vec<SearchChunk> {
    let mut chunks = Vec::new();
    let mut heading = None;
    let mut body = Vec::new();

    for line in content.lines() {
        if let Some(next_heading) = parse_heading(line) {
            push_search_chunk(&mut chunks, &heading, &mut body);
            heading = Some(next_heading);
            body.push(line.to_string());
        } else if line.trim().is_empty() {
            push_search_chunk(&mut chunks, &heading, &mut body);
        } else {
            body.push(line.to_string());
        }
    }
    push_search_chunk(&mut chunks, &heading, &mut body);

    if chunks.is_empty() {
        chunks.push(SearchChunk {
            heading: None,
            block_id: None,
            body: content.to_string(),
        });
    }
    chunks
}

fn push_search_chunk(
    chunks: &mut Vec<SearchChunk>,
    heading: &Option<String>,
    body: &mut Vec<String>,
) {
    if body.is_empty() {
        return;
    }
    let text = body.join("\n");
    let block_id = text.lines().rev().find_map(parse_block_id);
    chunks.push(SearchChunk {
        heading: heading.clone(),
        block_id,
        body: text,
    });
    body.clear();
}

fn parse_heading(line: &str) -> Option<String> {
    let trimmed = line.trim_start();
    let hashes = trimmed.bytes().take_while(|byte| *byte == b'#').count();
    if !(1..=6).contains(&hashes) || trimmed.as_bytes().get(hashes) != Some(&b' ') {
        return None;
    }
    let heading = trimmed[hashes + 1..].trim();
    (!heading.is_empty()).then(|| heading.to_string())
}

fn parse_block_id(line: &str) -> Option<String> {
    let trimmed = line.trim_end();
    let caret = trimmed.rfind('^')?;
    let bytes = trimmed.as_bytes();
    let valid_prefix = caret == 0
        || bytes[caret - 1].is_ascii_whitespace()
        || (caret >= 2 && &bytes[caret - 2..caret] == b"]]");
    if !valid_prefix {
        return None;
    }
    let id = &trimmed[caret + 1..];
    (!id.is_empty()
        && id
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_')))
    .then(|| id.to_string())
}

fn build_fts_query(query: &str) -> AppResult<String> {
    build_fts_query_with_joiner(query, " AND ")
}

fn build_fts_query_with_joiner(query: &str, joiner: &str) -> AppResult<String> {
    let jieba = Jieba::new();
    let mut tokens = Vec::new();
    for token in jieba.cut(query, false) {
        let token = token.trim();
        if token.chars().any(char::is_alphanumeric) {
            let escaped = format!("\"{}\"", token.replace('"', "\"\""));
            if !tokens.contains(&escaped) {
                tokens.push(escaped);
            }
        }
    }
    if tokens.is_empty() {
        return Err(AppError::InvalidInput(
            "search query contains no searchable terms".into(),
        ));
    }
    Ok(tokens.join(joiner))
}

fn truncate_chars(value: &str, max: usize) -> String {
    value.chars().take(max).collect()
}

fn extract_title(content: &str, relative_path: &str) -> String {
    content
        .lines()
        .find_map(|line| line.trim().strip_prefix("# ").map(str::trim))
        .filter(|title| !title.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            Path::new(relative_path)
                .file_stem()
                .and_then(|stem| stem.to_str())
                .unwrap_or(relative_path)
                .to_string()
        })
}

pub(crate) fn validate_scope(scope: &str) -> AppResult<&str> {
    let scope = scope.trim();
    if scope.is_empty() || scope.contains('/') || scope.contains('\\') || scope.contains("..") {
        return Err(AppError::InvalidInput(
            "scope must be a non-empty notes top-level directory".into(),
        ));
    }
    Ok(scope)
}

fn validate_citation(citation: &Citation) -> AppResult<()> {
    let path = citation.path.trim();
    if path.is_empty()
        || Path::new(path).is_absolute()
        || path.split(['/', '\\']).any(|part| part == "..")
    {
        return Err(AppError::UnsafePath(format!(
            "citation path must remain relative: {}",
            citation.path
        )));
    }
    Ok(())
}

fn repository_from_row(row: &Row<'_>) -> rusqlite::Result<Repository> {
    let path: String = row.get(2)?;
    Ok(Repository {
        id: row.get(0)?,
        name: row.get(1)?,
        path: crate::path_safety::strip_windows_verbatim_prefix(&path),
        created_at: row.get(3)?,
        updated_at: row.get(4)?,
    })
}

fn assistant_history_from_row(row: &Row<'_>) -> rusqlite::Result<AssistantHistoryEntry> {
    let kind: String = row.get(2)?;
    let image_count: i64 = row.get(4)?;
    let result_json: String = row.get(5)?;
    Ok(AssistantHistoryEntry {
        id: row.get(0)?,
        repository_id: row.get(1)?,
        kind: match kind.as_str() {
            "question" => AssistantRequestKind::Question,
            "exercise" => AssistantRequestKind::Exercise,
            _ => {
                return Err(rusqlite::Error::FromSqlConversionFailure(
                    2,
                    rusqlite::types::Type::Text,
                    Box::new(std::io::Error::new(
                        std::io::ErrorKind::InvalidData,
                        format!("invalid assistant history kind: {kind}"),
                    )),
                ));
            }
        },
        question_text: row.get(3)?,
        image_count: u32::try_from(image_count).map_err(|error| {
            rusqlite::Error::FromSqlConversionFailure(
                4,
                rusqlite::types::Type::Integer,
                Box::new(error),
            )
        })?,
        result: json_from_sql(&result_json)?,
        created_at: row.get(6)?,
    })
}

fn correction_from_row(row: &Row<'_>) -> rusqlite::Result<Correction> {
    let citation_json: String = row.get(2)?;
    let state: String = row.get(6)?;
    Ok(Correction {
        id: row.get(0)?,
        repository_id: row.get(1)?,
        citation: json_from_sql(&citation_json)?,
        original_text: row.get(3)?,
        replacement_text: row.get(4)?,
        reason: row.get(5)?,
        state: CorrectionState::try_from(state.as_str()).map_err(|error| {
            rusqlite::Error::FromSqlConversionFailure(
                6,
                rusqlite::types::Type::Text,
                Box::new(std::io::Error::new(std::io::ErrorKind::InvalidData, error)),
            )
        })?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

fn question_from_row(row: &Row<'_>) -> rusqlite::Result<ChoiceQuestion> {
    let choices_json: String = row.get(2)?;
    let citation_json: String = row.get(5)?;
    let correct_index: i64 = row.get(3)?;
    Ok(ChoiceQuestion {
        id: row.get(0)?,
        prompt: row.get(1)?,
        choices: json_from_sql(&choices_json)?,
        correct_index: usize::try_from(correct_index).map_err(|error| {
            rusqlite::Error::FromSqlConversionFailure(
                3,
                rusqlite::types::Type::Integer,
                Box::new(error),
            )
        })?,
        explanation: row.get(4)?,
        citation: json_from_sql(&citation_json)?,
        created_at: row.get(6)?,
    })
}

fn json_from_sql<T: serde::de::DeserializeOwned>(value: &str) -> rusqlite::Result<T> {
    serde_json::from_str(value).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(
            value.len(),
            rusqlite::types::Type::Text,
            Box::new(error),
        )
    })
}

fn migrate_schema(connection: &mut Connection) -> AppResult<()> {
    connection.execute_batch(CORE_SCHEMA)?;
    let transaction = connection.transaction()?;

    let highlight_columns = {
        let mut statement = transaction.prepare("PRAGMA table_info(highlights)")?;
        let columns = statement
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<Result<Vec<_>, _>>()?;
        columns
    };
    if !highlight_columns.iter().any(|column| column == "kind") {
        transaction.execute_batch(
            "ALTER TABLE highlights
             ADD COLUMN kind TEXT NOT NULL DEFAULT 'text'
             CHECK(kind IN ('text', 'formula'));",
        )?;
    }

    let daily_focus_columns = {
        let mut statement = transaction.prepare("PRAGMA table_info(daily_focus)")?;
        let columns = statement
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<Result<Vec<_>, _>>()?;
        columns
    };
    if !daily_focus_columns.iter().any(|column| column == "scope") {
        transaction.execute_batch("ALTER TABLE daily_focus RENAME TO daily_focus_legacy;")?;
        transaction.execute_batch(DAILY_FOCUS_SCHEMA)?;
        transaction.execute_batch(
            "INSERT INTO daily_focus (id, repository_id, scope, date, items_json, created_at)
             SELECT id, repository_id, 'CFA L2', date, items_json, created_at
             FROM daily_focus_legacy;
             DROP TABLE daily_focus_legacy;",
        )?;
    }

    let corrections_sql: Option<String> = transaction
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'corrections'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    if corrections_sql
        .as_deref()
        .is_some_and(|sql| !sql.contains("'open'"))
    {
        transaction.execute_batch(
            "ALTER TABLE corrections RENAME TO corrections_legacy;
             CREATE TABLE corrections (
                 id INTEGER PRIMARY KEY,
                 repository_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
                 citation_json TEXT NOT NULL,
                 original_text TEXT NOT NULL,
                 replacement_text TEXT NOT NULL,
                 reason TEXT NOT NULL,
                 state TEXT NOT NULL CHECK(state IN ('open', 'accepted', 'rejected')),
                 created_at INTEGER NOT NULL,
                 updated_at INTEGER NOT NULL
             );
             INSERT INTO corrections
                 (id, repository_id, citation_json, original_text, replacement_text, reason, state, created_at, updated_at)
             SELECT id, repository_id, citation_json, original_text, replacement_text, reason,
                    CASE state
                        WHEN 'accepted' THEN 'accepted'
                        WHEN 'applied' THEN 'accepted'
                        WHEN 'rejected' THEN 'rejected'
                        ELSE 'open'
                    END,
                    created_at, updated_at
             FROM corrections_legacy;
             DROP TABLE corrections_legacy;",
        )?;
    } else if corrections_sql.is_none() {
        transaction.execute_batch(CORRECTIONS_SCHEMA)?;
    }

    let formulas_sql: Option<String> = transaction
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'formulas'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    if formulas_sql
        .as_deref()
        .is_some_and(|sql| sql.contains("latex"))
    {
        // The pre-marker formulas schema is obsolete; old rows were cleared
        // already, so simply rebuild the table.
        transaction.execute_batch("DROP TABLE formulas;")?;
        transaction.execute_batch(FORMULAS_SCHEMA)?;
    }
    transaction.execute_batch("DROP TABLE IF EXISTS removed_formulas;")?;

    let fts_columns = {
        let mut statement = transaction.prepare("PRAGMA table_info(document_fts)")?;
        let columns = statement
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<Result<Vec<_>, _>>()?;
        columns
    };
    let expected = ["document_id", "heading", "block_id", "title", "body"];
    if !fts_columns.is_empty()
        && fts_columns
            .iter()
            .map(String::as_str)
            .ne(expected.iter().copied())
    {
        transaction.execute_batch("DROP TABLE document_fts;")?;
        transaction.execute("UPDATE documents SET content_hash = ''", [])?;
    }
    transaction.execute_batch(FTS_SCHEMA)?;
    transaction.commit()?;
    Ok(())
}

fn now_timestamp() -> AppResult<i64> {
    system_time_nanos(SystemTime::now()).map(|nanos| nanos / 1_000_000)
}

fn system_time_nanos(time: SystemTime) -> AppResult<i64> {
    let duration = time
        .duration_since(UNIX_EPOCH)
        .map_err(|error| AppError::InvalidInput(format!("time is before Unix epoch: {error}")))?;
    i64::try_from(duration.as_nanos())
        .map_err(|_| AppError::InvalidInput("timestamp is out of range".into()))
}

struct DocumentMetadata {
    id: i64,
    hash: String,
}

struct SearchChunk {
    heading: Option<String>,
    block_id: Option<String>,
    body: String,
}

const SEARCH_SQL: &str = "
SELECT d.id, d.repository_id, d.relative_path, d.title,
       NULLIF(document_fts.heading, ''), NULLIF(document_fts.block_id, ''),
       snippet(document_fts, 4, '<mark>', '</mark>', ' … ', 24),
       bm25(document_fts, 0.0, 2.0, 0.0, 4.0, 1.0)
FROM document_fts
JOIN documents d ON d.id = document_fts.document_id
WHERE document_fts MATCH ?1
ORDER BY bm25(document_fts, 0.0, 2.0, 0.0, 4.0, 1.0), d.relative_path
LIMIT ?2";

const SEARCH_SQL_WITH_REPOSITORY: &str = "
SELECT d.id, d.repository_id, d.relative_path, d.title,
       NULLIF(document_fts.heading, ''), NULLIF(document_fts.block_id, ''),
       snippet(document_fts, 4, '<mark>', '</mark>', ' … ', 24),
       bm25(document_fts, 0.0, 2.0, 0.0, 4.0, 1.0)
FROM document_fts
JOIN documents d ON d.id = document_fts.document_id
WHERE document_fts MATCH ?1 AND d.repository_id = ?2
ORDER BY bm25(document_fts, 0.0, 2.0, 0.0, 4.0, 1.0), d.relative_path
LIMIT ?3";

const CORE_SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS repositories (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    path TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY,
    repository_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    relative_path TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    mtime_ns INTEGER NOT NULL,
    size INTEGER NOT NULL,
    indexed_at INTEGER NOT NULL,
    UNIQUE(repository_id, relative_path)
);
CREATE TABLE IF NOT EXISTS questions (
    id INTEGER PRIMARY KEY,
    prompt TEXT NOT NULL,
    choices_json TEXT NOT NULL,
    correct_index INTEGER NOT NULL,
    explanation TEXT NOT NULL,
    citation_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS attempts (
    id INTEGER PRIMARY KEY,
    question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    selected_index INTEGER NOT NULL,
    is_correct INTEGER NOT NULL,
    attempted_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS attempts_question_id ON attempts(question_id);
CREATE TABLE IF NOT EXISTS daily_focus (
    id INTEGER PRIMARY KEY,
    repository_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    scope TEXT NOT NULL,
    date TEXT NOT NULL,
    items_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(repository_id, scope, date)
);
CREATE TABLE IF NOT EXISTS assistant_history (
    id INTEGER PRIMARY KEY,
    repository_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('question', 'exercise')),
    question_text TEXT NOT NULL,
    image_count INTEGER NOT NULL,
    result_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS assistant_history_repository_created
ON assistant_history(repository_id, created_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS formulas (
    id INTEGER PRIMARY KEY,
    repository_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    relative_path TEXT NOT NULL,
    heading TEXT,
    marker_index INTEGER NOT NULL,
    source_markdown TEXT NOT NULL,
    source_hash TEXT NOT NULL,
    ai_markdown TEXT,
    ai_model TEXT,
    enriched_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(repository_id, relative_path, marker_index)
);
CREATE TABLE IF NOT EXISTS highlights (
    id INTEGER PRIMARY KEY,
    repository_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    relative_path TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'text' CHECK(kind IN ('text', 'formula')),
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
CREATE INDEX IF NOT EXISTS highlights_document_position
    ON highlights(repository_id, relative_path, start_offset, id);
"#;

const DAILY_FOCUS_SCHEMA: &str = r#"
CREATE TABLE daily_focus (
    id INTEGER PRIMARY KEY,
    repository_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    scope TEXT NOT NULL,
    date TEXT NOT NULL,
    items_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(repository_id, scope, date)
);
"#;

const FORMULAS_SCHEMA: &str = r#"
CREATE TABLE formulas (
    id INTEGER PRIMARY KEY,
    repository_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    relative_path TEXT NOT NULL,
    heading TEXT,
    marker_index INTEGER NOT NULL,
    source_markdown TEXT NOT NULL,
    source_hash TEXT NOT NULL,
    ai_markdown TEXT,
    ai_model TEXT,
    enriched_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(repository_id, relative_path, marker_index)
);
"#;

const CORRECTIONS_SCHEMA: &str = r#"
CREATE TABLE corrections (
    id INTEGER PRIMARY KEY,
    repository_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    citation_json TEXT NOT NULL,
    original_text TEXT NOT NULL,
    replacement_text TEXT NOT NULL,
    reason TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('open', 'accepted', 'rejected')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
"#;

const FTS_SCHEMA: &str = r#"
CREATE VIRTUAL TABLE IF NOT EXISTS document_fts USING fts5(
    document_id UNINDEXED,
    heading,
    block_id UNINDEXED,
    title,
    body,
    tokenize = 'unicode61 remove_diacritics 2'
);
"#;
