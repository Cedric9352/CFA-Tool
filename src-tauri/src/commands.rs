use crate::ai;
use crate::close_behavior::CloseBehaviorState;
use crate::db::Database;
use crate::error::{CommandError, CommandResult};
use crate::git;
use crate::markdown;
use crate::models::*;
use tauri::State;

#[tauri::command]
pub fn default_notes_path() -> String {
    std::env::current_exe()
        .map(|executable| crate::default_notes_path(&executable))
        .unwrap_or_default()
}

#[tauri::command]
pub fn add_repository(
    database: State<'_, Database>,
    input: AddRepositoryInput,
) -> CommandResult<Repository> {
    database.add_repository(input).map_err(CommandError::from)
}

#[tauri::command]
pub fn list_repositories(database: State<'_, Database>) -> CommandResult<Vec<Repository>> {
    database.list_repositories().map_err(CommandError::from)
}

#[tauri::command]
pub fn remove_repository(
    database: State<'_, Database>,
    input: RepositoryIdInput,
) -> CommandResult<()> {
    database
        .remove_repository(input.repository_id)
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn index_repository(
    database: State<'_, Database>,
    input: RepositoryIdInput,
) -> CommandResult<IndexReport> {
    database
        .index_repository(input.repository_id)
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn list_documents(
    database: State<'_, Database>,
    input: RepositoryIdInput,
) -> CommandResult<Vec<DocumentSummary>> {
    database
        .list_documents(input.repository_id)
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn search_documents(
    database: State<'_, Database>,
    input: SearchInput,
) -> CommandResult<Vec<SearchHit>> {
    database.search(input).map_err(CommandError::from)
}

#[tauri::command]
pub fn read_document(
    database: State<'_, Database>,
    input: ReadDocumentInput,
) -> CommandResult<DocumentContent> {
    database
        .read_document(input.repository_id, &input.relative_path)
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn read_attachment(
    database: State<'_, Database>,
    input: ReadAttachmentInput,
) -> CommandResult<AttachmentContent> {
    database
        .read_attachment(input.repository_id, &input.relative_path)
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn parse_markdown(input: ParseMarkdownInput) -> ParsedMarkdown {
    markdown::parse_markdown(&input.markdown)
}

#[tauri::command]
pub fn git_status(
    database: State<'_, Database>,
    input: RepositoryIdInput,
) -> CommandResult<GitStatusResult> {
    let repository = database
        .repository(input.repository_id)
        .map_err(CommandError::from)?;
    git::status(repository.path).map_err(CommandError::from)
}

#[tauri::command]
pub fn git_sync(
    database: State<'_, Database>,
    input: GitSyncInput,
) -> CommandResult<GitSyncOutcome> {
    let repository = database
        .repository(input.repository_id)
        .map_err(CommandError::from)?;
    git::sync_remote_mirror(
        repository.path,
        input.remote.as_deref(),
        input.branch.as_deref(),
    )
    .map_err(CommandError::from)
}

#[tauri::command]
pub fn load_attachment(
    database: State<'_, Database>,
    input: LoadAttachmentInput,
) -> CommandResult<AttachmentContent> {
    let relative_path = database
        .resolve_attachment(input.repository_id, &input.document_path, &input.target)
        .map_err(CommandError::from)?;
    database
        .read_attachment(input.repository_id, &relative_path)
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn create_correction(
    database: State<'_, Database>,
    input: CreateCorrectionInput,
) -> CommandResult<Correction> {
    database
        .create_correction(input)
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn transition_correction(
    database: State<'_, Database>,
    input: TransitionCorrectionInput,
) -> CommandResult<Correction> {
    database
        .transition_correction(input.correction_id, input.action)
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn list_corrections(
    database: State<'_, Database>,
    input: ListCorrectionsInput,
) -> CommandResult<Vec<Correction>> {
    database
        .list_corrections(input.repository_id, input.status)
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn create_question(
    database: State<'_, Database>,
    input: CreateQuestionInput,
) -> CommandResult<ChoiceQuestion> {
    database.create_question(input).map_err(CommandError::from)
}

#[tauri::command]
pub fn list_questions(database: State<'_, Database>) -> CommandResult<Vec<ChoiceQuestion>> {
    database.list_questions().map_err(CommandError::from)
}

#[tauri::command]
pub fn submit_attempt(
    database: State<'_, Database>,
    input: SubmitAttemptInput,
) -> CommandResult<AttemptResult> {
    database
        .submit_attempt(input.question_id, input.selected_index)
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn quiz_stats(database: State<'_, Database>) -> CommandResult<QuizStats> {
    database.quiz_stats().map_err(CommandError::from)
}

#[tauri::command]
pub fn save_api_key(input: SaveApiKeyInput) -> CommandResult<ApiKeyStatus> {
    ai::save_api_key(&input.api_key).map_err(CommandError::from)?;
    Ok(ApiKeyStatus { configured: true })
}

#[tauri::command]
pub fn delete_api_key() -> CommandResult<ApiKeyStatus> {
    ai::delete_api_key().map_err(CommandError::from)?;
    Ok(ApiKeyStatus { configured: false })
}

#[tauri::command]
pub fn api_key_status() -> CommandResult<ApiKeyStatus> {
    ai::has_api_key()
        .map(|configured| ApiKeyStatus { configured })
        .map_err(CommandError::from)
}

#[tauri::command]
pub async fn generate_notes(input: GenerateNotesInput) -> CommandResult<GeneratedNote> {
    ai::generate_notes(input).await.map_err(CommandError::from)
}

#[tauri::command]
pub async fn verify_answer(input: VerifyAnswerInput) -> CommandResult<VerificationResult> {
    ai::verify_answer(input).await.map_err(CommandError::from)
}

#[tauri::command]
pub async fn test_ai_connection(
    input: TestAiConnectionInput,
) -> CommandResult<AiConnectionTestResult> {
    ai::test_ai_connection(&input.config)
        .await
        .map_err(CommandError::from)
}

#[tauri::command]
pub async fn answer_question(
    database: State<'_, Database>,
    input: AnswerQuestionInput,
) -> CommandResult<AnswerQuestionResult> {
    if input.images.is_empty() {
        let sources = database
            .retrieve_sources(input.repository_id, &input.text, 8)
            .map_err(CommandError::from)?;
        let result = ai::answer_question(&input.config, input.kind, &input.text, &sources, &[])
            .await
            .map_err(CommandError::from)?;
        database
            .save_assistant_history(input.repository_id, input.kind, &input.text, 0, &result)
            .map_err(CommandError::from)?;
        return Ok(result);
    }

    let extracted =
        ai::extract_question_from_images(&input.config, input.kind, &input.text, &input.images)
            .await
            .map_err(CommandError::from)?;
    let history_text = extracted.canonical_question.clone();
    let merged_text = ai::merge_extracted_question_text(&input.text, &extracted);
    let sources = database
        .retrieve_sources(input.repository_id, &merged_text, 8)
        .map_err(CommandError::from)?;
    let result = ai::answer_question(
        &input.config,
        input.kind,
        &merged_text,
        &sources,
        &input.images,
    )
    .await
    .map_err(CommandError::from)?;
    database
        .save_assistant_history(
            input.repository_id,
            input.kind,
            &history_text,
            input.images.len() as u32,
            &result,
        )
        .map_err(CommandError::from)?;
    Ok(result)
}

#[tauri::command]
pub fn close_behavior_status(state: State<'_, CloseBehaviorState>) -> CloseBehaviorStatus {
    CloseBehaviorStatus {
        behavior: state.get(),
    }
}

#[tauri::command]
pub fn set_close_behavior(
    state: State<'_, CloseBehaviorState>,
    input: SetCloseBehaviorInput,
) -> CloseBehaviorStatus {
    state.set(input.behavior);
    CloseBehaviorStatus {
        behavior: state.get(),
    }
}

#[tauri::command]
pub fn list_assistant_history(
    database: State<'_, Database>,
    input: ListAssistantHistoryInput,
) -> CommandResult<Vec<AssistantHistoryEntry>> {
    database
        .list_assistant_history(input.repository_id, input.limit.unwrap_or(200))
        .map_err(CommandError::from)
}

#[tauri::command]
pub async fn generate_daily_focus(
    database: State<'_, Database>,
    input: GenerateDailyFocusInput,
) -> CommandResult<DailyFocusResult> {
    let date = database.current_date().map_err(CommandError::from)?;
    if !input.force {
        if let Some(cached) = database
            .get_daily_focus(input.repository_id, &date)
            .map_err(CommandError::from)?
        {
            return Ok(cached);
        }
    }
    let history = database
        .list_daily_focus(input.repository_id, 365)
        .map_err(CommandError::from)?;
    let sources = database
        .daily_focus_sources(input.repository_id, 20)
        .map_err(CommandError::from)?;
    if sources.is_empty() {
        return Err(CommandError::from(crate::error::AppError::NotFound(
            "no indexed note sources are available".into(),
        )));
    }
    let result = ai::generate_daily_focus(&input.config, &date, &sources, &history)
        .await
        .map_err(CommandError::from)?;
    database
        .save_daily_focus(input.repository_id, &result)
        .map_err(CommandError::from)?;
    Ok(result)
}

#[tauri::command]
pub fn list_daily_focus_history(
    database: State<'_, Database>,
    input: ListDailyFocusHistoryInput,
) -> CommandResult<Vec<DailyFocusResult>> {
    database
        .list_daily_focus(input.repository_id, input.limit.unwrap_or(30))
        .map_err(CommandError::from)
}
