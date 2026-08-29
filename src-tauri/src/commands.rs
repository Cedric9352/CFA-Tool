use crate::ai;
use crate::close_behavior::CloseBehaviorState;
use crate::db::Database;
use crate::error::{CommandError, CommandResult};
use crate::git;
use crate::markdown;
use crate::models::*;
use crate::question_bank::{
    self, CaptureQuestionBankLoginInput, QuestionBankCredentialStatus, QuestionBankState,
    QuestionBankUrlInput,
};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{
    LogicalPosition, LogicalSize, Manager, Position, Rect, Size, State, Webview, WebviewBuilder,
    WebviewUrl,
};

const MAX_QUESTION_BANK_BOUND: f64 = 100_000.0;

fn window_error(error: impl std::fmt::Display) -> CommandError {
    CommandError {
        code: "window_error",
        message: error.to_string(),
    }
}

fn ensure_main_caller(caller: &tauri::Window) -> CommandResult<()> {
    if caller.label() != "main" {
        return Err(window_error(
            "question bank commands are restricted to the main window",
        ));
    }
    Ok(())
}

pub fn validate_question_bank_url(value: &str) -> Result<tauri::Url, crate::error::AppError> {
    question_bank::validate_url(value)
}

pub fn validate_question_bank_bounds(
    bounds: QuestionBankBounds,
) -> Result<QuestionBankBounds, crate::error::AppError> {
    let values = [bounds.x, bounds.y, bounds.width, bounds.height];
    if values.iter().any(|value| !value.is_finite()) {
        return Err(crate::error::AppError::InvalidInput(
            "question bank bounds must be finite".into(),
        ));
    }
    if bounds.x < 0.0 || bounds.y < 0.0 || bounds.width <= 0.0 || bounds.height <= 0.0 {
        return Err(crate::error::AppError::InvalidInput(
            "question bank bounds must have non-negative coordinates and positive size".into(),
        ));
    }
    if values.iter().any(|value| *value > MAX_QUESTION_BANK_BOUND) {
        return Err(crate::error::AppError::InvalidInput(format!(
            "question bank bounds cannot exceed {MAX_QUESTION_BANK_BOUND}"
        )));
    }
    Ok(bounds)
}

fn question_bank_rect(bounds: QuestionBankBounds) -> Rect {
    Rect {
        position: Position::Logical(LogicalPosition::new(bounds.x, bounds.y)),
        size: Size::Logical(LogicalSize::new(bounds.width, bounds.height)),
    }
}

fn place_question_bank_bounds(
    bounds: QuestionBankBounds,
    left_inset: f64,
    top_inset: f64,
    visible_width: f64,
    visible_height: f64,
) -> Result<QuestionBankBounds, String> {
    let available_width = (visible_width - bounds.x).max(0.0);
    let available_height = (visible_height - bounds.y).max(0.0);
    if available_width <= 0.0 || available_height <= 0.0 {
        return Err("question bank bounds are outside the visible content area".into());
    }
    Ok(QuestionBankBounds {
        x: left_inset + bounds.x,
        y: top_inset + bounds.y,
        width: bounds.width.min(available_width),
        height: bounds.height.min(available_height),
    })
}

#[cfg(target_os = "macos")]
fn question_bank_native_bounds(
    caller: &tauri::Window,
    bounds: QuestionBankBounds,
) -> CommandResult<QuestionBankBounds> {
    use objc2_app_kit::NSWindow;
    use std::sync::mpsc::channel;

    let window_ptr = caller.ns_window().map_err(window_error)? as usize;
    let (tx, rx) = channel();
    caller
        .run_on_main_thread(move || {
            let result: Result<QuestionBankBounds, String> = (|| {
                // Tauri's visible title bar uses a full-size native content view.
                // The DOM viewport starts in contentLayoutRect, while child
                // WebViews are positioned from the full NSContentView origin.
                let window = unsafe { &*(window_ptr as *const NSWindow) };
                let content_view = window
                    .contentView()
                    .ok_or_else(|| "main window has no content view".to_string())?;
                let parent = content_view.bounds();
                let layout = window.contentLayoutRect();
                let left_inset = (layout.origin.x - parent.origin.x).max(0.0);
                let top_inset =
                    (parent.size.height - (layout.origin.y - parent.origin.y) - layout.size.height)
                        .max(0.0);
                place_question_bank_bounds(
                    bounds,
                    left_inset,
                    top_inset,
                    layout.size.width,
                    layout.size.height,
                )
            })();
            let _ = tx.send(result);
        })
        .map_err(window_error)?;
    rx.recv()
        .map_err(|error| window_error(format!("could not read native content bounds: {error}")))?
        .map_err(window_error)
}

#[cfg(not(target_os = "macos"))]
fn question_bank_native_bounds(
    _caller: &tauri::Window,
    bounds: QuestionBankBounds,
) -> CommandResult<QuestionBankBounds> {
    Ok(bounds)
}

#[cfg(test)]
mod question_bank_tests {
    use super::{
        place_question_bank_bounds, validate_question_bank_bounds, validate_question_bank_url,
    };
    use crate::models::QuestionBankBounds;

    #[test]
    fn accepts_https_and_rejects_unsafe_question_bank_urls() {
        assert!(validate_question_bank_url("https://practice.example.com/login").is_ok());
        for value in [
            "http://practice.example.com",
            "file:///tmp/question-bank.html",
            "javascript:alert(1)",
            "data:text/html,test",
            "https://user:secret@practice.example.com",
            "not a url",
        ] {
            assert!(
                validate_question_bank_url(value).is_err(),
                "URL must be rejected: {value}"
            );
        }
    }

    #[test]
    fn accepts_css_logical_pixel_bounds() {
        let bounds = QuestionBankBounds {
            x: 12.5,
            y: 48.0,
            width: 1024.25,
            height: 640.5,
        };
        assert_eq!(validate_question_bank_bounds(bounds).unwrap(), bounds);
    }

    #[test]
    fn offsets_and_clips_bounds_to_visible_native_content() {
        let bounds = QuestionBankBounds {
            x: 0.0,
            y: 56.0,
            width: 1200.0,
            height: 744.0,
        };
        assert_eq!(
            place_question_bank_bounds(bounds, 0.0, 28.0, 1200.0, 772.0).unwrap(),
            QuestionBankBounds {
                x: 0.0,
                y: 84.0,
                width: 1200.0,
                height: 716.0,
            }
        );
    }

    #[test]
    fn rejects_invalid_question_bank_bounds() {
        let valid = QuestionBankBounds {
            x: 0.0,
            y: 0.0,
            width: 800.0,
            height: 600.0,
        };
        for bounds in [
            QuestionBankBounds {
                x: f64::NAN,
                ..valid
            },
            QuestionBankBounds {
                y: f64::INFINITY,
                ..valid
            },
            QuestionBankBounds { x: -1.0, ..valid },
            QuestionBankBounds { y: -1.0, ..valid },
            QuestionBankBounds {
                width: 0.0,
                ..valid
            },
            QuestionBankBounds {
                height: -1.0,
                ..valid
            },
            QuestionBankBounds {
                width: 100_000.1,
                ..valid
            },
            QuestionBankBounds {
                height: 100_001.0,
                ..valid
            },
        ] {
            assert!(
                validate_question_bank_bounds(bounds).is_err(),
                "bounds must be rejected: {bounds:?}"
            );
        }
    }
}

#[tauri::command]
pub async fn show_question_bank(
    caller: tauri::Window,
    state: State<'_, QuestionBankState>,
    input: ShowQuestionBankInput,
) -> CommandResult<()> {
    ensure_main_caller(&caller)?;
    let url = validate_question_bank_url(&input.url).map_err(CommandError::from)?;
    let bounds = validate_question_bank_bounds(input.bounds).map_err(CommandError::from)?;
    let bounds = question_bank_native_bounds(&caller, bounds)?;
    let origin = question_bank::canonical_origin(&url);
    let generation = state.configure_session(&origin);
    let app = caller.app_handle();
    state
        .ensure_capture_capability(app, &origin)
        .map_err(CommandError::from)?;

    if let Some(webview) = app.get_webview(question_bank::WEBVIEW_LABEL) {
        let reusable = webview
            .url()
            .map(|current| question_bank::matches_origin(&current, &origin))
            .unwrap_or(false);
        if reusable {
            webview
                .set_bounds(question_bank_rect(bounds))
                .map_err(window_error)?;
            webview.show().map_err(window_error)?;
            webview.set_focus().map_err(window_error)?;
            question_bank::autofill(&webview, &state).map_err(CommandError::from)?;
            return Ok(());
        }
        webview.close().map_err(window_error)?;
    }

    let capture_script =
        question_bank::capture_script(&origin, generation).map_err(CommandError::from)?;
    let navigation_origin = origin.clone();
    let page_origin = origin.clone();
    let webview = caller
        .add_child(
            WebviewBuilder::new(question_bank::WEBVIEW_LABEL, WebviewUrl::External(url))
                .initialization_script(capture_script)
                .on_navigation(move |url| question_bank::matches_origin(url, &navigation_origin))
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .on_page_load(move |webview, payload| {
                    if payload.event() == PageLoadEvent::Finished
                        && question_bank::matches_origin(payload.url(), &page_origin)
                    {
                        let state = webview.state::<QuestionBankState>();
                        let _ = question_bank::autofill(&webview, &state);
                    }
                }),
            LogicalPosition::new(bounds.x, bounds.y),
            LogicalSize::new(bounds.width, bounds.height),
        )
        .map_err(window_error)?;
    webview.show().map_err(window_error)?;
    webview.set_focus().map_err(window_error)?;
    Ok(())
}

#[tauri::command]
pub fn set_question_bank_bounds(
    caller: tauri::Window,
    input: SetQuestionBankBoundsInput,
) -> CommandResult<()> {
    ensure_main_caller(&caller)?;
    let bounds = validate_question_bank_bounds(input.bounds).map_err(CommandError::from)?;
    let bounds = question_bank_native_bounds(&caller, bounds)?;
    if let Some(webview) = caller
        .app_handle()
        .get_webview(question_bank::WEBVIEW_LABEL)
    {
        webview
            .set_bounds(question_bank_rect(bounds))
            .map_err(window_error)?;
    }
    Ok(())
}

#[tauri::command]
pub fn hide_question_bank(caller: tauri::Window) -> CommandResult<()> {
    ensure_main_caller(&caller)?;
    if let Some(webview) = caller
        .app_handle()
        .get_webview(question_bank::WEBVIEW_LABEL)
    {
        webview.hide().map_err(window_error)?;
    }
    Ok(())
}

#[tauri::command]
pub fn close_question_bank(
    caller: tauri::Window,
    state: State<'_, QuestionBankState>,
) -> CommandResult<()> {
    ensure_main_caller(&caller)?;
    if let Some(webview) = caller
        .app_handle()
        .get_webview(question_bank::WEBVIEW_LABEL)
    {
        webview.close().map_err(window_error)?;
    }
    state.reset_session();
    Ok(())
}

#[tauri::command]
pub fn capture_question_bank_login(
    caller: Webview,
    state: State<'_, QuestionBankState>,
    input: CaptureQuestionBankLoginInput,
) -> CommandResult<QuestionBankCredentialStatus> {
    let origin = question_bank::authorize_capture_caller(&caller, input.generation)?;
    state.capture(&origin, input).map_err(CommandError::from)
}

#[tauri::command]
pub fn question_bank_credential_status(
    caller: tauri::Window,
    state: State<'_, QuestionBankState>,
    input: QuestionBankUrlInput,
) -> CommandResult<QuestionBankCredentialStatus> {
    ensure_main_caller(&caller)?;
    let url = question_bank::validate_url(&input.url).map_err(CommandError::from)?;
    state
        .status(&question_bank::canonical_origin(&url))
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn save_question_bank_credential(
    caller: tauri::Window,
    state: State<'_, QuestionBankState>,
) -> CommandResult<QuestionBankCredentialStatus> {
    ensure_main_caller(&caller)?;
    state.save_pending().map_err(CommandError::from)
}

#[tauri::command]
pub fn dismiss_question_bank_credential(
    caller: tauri::Window,
    state: State<'_, QuestionBankState>,
) -> CommandResult<QuestionBankCredentialStatus> {
    ensure_main_caller(&caller)?;
    state.dismiss_pending().map_err(CommandError::from)
}

#[tauri::command]
pub fn delete_question_bank_credential(
    caller: tauri::Window,
    state: State<'_, QuestionBankState>,
    input: QuestionBankUrlInput,
) -> CommandResult<QuestionBankCredentialStatus> {
    ensure_main_caller(&caller)?;
    let url = question_bank::validate_url(&input.url).map_err(CommandError::from)?;
    state
        .delete(&question_bank::canonical_origin(&url))
        .map_err(CommandError::from)
}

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
pub fn list_highlights(
    database: State<'_, Database>,
    input: ReadDocumentInput,
) -> CommandResult<Vec<UserHighlight>> {
    database
        .list_highlights(input.repository_id, &input.relative_path)
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn create_highlight(
    database: State<'_, Database>,
    input: CreateHighlightInput,
) -> CommandResult<UserHighlight> {
    database.create_highlight(input).map_err(CommandError::from)
}

#[tauri::command]
pub fn update_highlight_color(
    database: State<'_, Database>,
    input: UpdateHighlightColorInput,
) -> CommandResult<UserHighlight> {
    database
        .update_highlight_color(input)
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn delete_highlight(
    database: State<'_, Database>,
    input: HighlightIdInput,
) -> CommandResult<()> {
    database.delete_highlight(input).map_err(CommandError::from)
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
            .get_daily_focus(input.repository_id, &input.scope, &date)
            .map_err(CommandError::from)?
        {
            return Ok(cached);
        }
    }
    let history = database
        .list_daily_focus(input.repository_id, &input.scope, 365)
        .map_err(CommandError::from)?;
    let sources = database
        .daily_focus_sources(input.repository_id, &input.scope, 20)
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
        .save_daily_focus(input.repository_id, &input.scope, &result)
        .map_err(CommandError::from)?;
    Ok(result)
}

#[tauri::command]
pub fn list_daily_focus_history(
    database: State<'_, Database>,
    input: ListDailyFocusHistoryInput,
) -> CommandResult<Vec<DailyFocusResult>> {
    database
        .list_daily_focus(input.repository_id, &input.scope, input.limit.unwrap_or(30))
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn list_formulas(
    database: State<'_, Database>,
    input: ListFormulasInput,
) -> CommandResult<Vec<Formula>> {
    database
        .list_formulas(input.repository_id, &input.scope)
        .map_err(CommandError::from)
}

#[tauri::command]
pub async fn enrich_formulas_ai(
    database: State<'_, Database>,
    input: EnrichFormulasAiInput,
) -> CommandResult<FormulaEnrichReport> {
    let pending = database
        .pending_formulas(input.repository_id, &input.scope)
        .map_err(CommandError::from)?;
    if pending.is_empty() {
        return Ok(FormulaEnrichReport {
            total: 0,
            completed: 0,
            remaining: 0,
        });
    }
    let entries: Vec<(i64, String, String)> = pending
        .iter()
        .map(|formula| {
            (
                formula.id,
                formula.relative_path.clone(),
                formula.source_markdown.clone(),
            )
        })
        .collect();
    let total = entries.len();
    let enriched = ai::enrich_formulas(&input.config, &entries)
        .await
        .map_err(CommandError::from)?;
    let mut completed = 0;
    for (id, markdown) in enriched {
        database
            .save_formula_ai(
                input.repository_id,
                &input.scope,
                id,
                &markdown,
                &input.config.model,
            )
            .map_err(CommandError::from)?;
        completed += 1;
    }
    Ok(FormulaEnrichReport {
        total,
        completed,
        remaining: total - completed,
    })
}
