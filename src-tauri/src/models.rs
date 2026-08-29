use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Repository {
    pub id: i64,
    pub name: String,
    pub path: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AddRepositoryInput {
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RepositoryIdInput {
    pub repository_id: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct IndexReport {
    pub scanned: usize,
    pub added: usize,
    pub updated: usize,
    pub unchanged: usize,
    pub deleted: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SearchInput {
    pub repository_id: Option<i64>,
    pub query: String,
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SearchHit {
    pub document_id: i64,
    pub repository_id: i64,
    pub relative_path: String,
    pub title: String,
    pub heading: Option<String>,
    pub block_id: Option<String>,
    pub excerpt: String,
    pub score: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DocumentSummary {
    pub repository_id: i64,
    pub relative_path: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ReadDocumentInput {
    pub repository_id: i64,
    pub relative_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DocumentContent {
    pub repository_id: i64,
    pub relative_path: String,
    pub title: String,
    pub content: String,
    pub content_hash: String,
    pub mtime_ns: i64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum HighlightKind {
    Text,
    Formula,
}

impl HighlightKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Text => "text",
            Self::Formula => "formula",
        }
    }
}

impl TryFrom<&str> for HighlightKind {
    type Error = String;

    fn try_from(value: &str) -> Result<Self, Self::Error> {
        match value {
            "text" => Ok(Self::Text),
            "formula" => Ok(Self::Formula),
            _ => Err(format!("unknown highlight kind: {value}")),
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum HighlightColor {
    Yellow,
    Green,
    Blue,
    Pink,
    Purple,
    Orange,
}

impl HighlightColor {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Yellow => "yellow",
            Self::Green => "green",
            Self::Blue => "blue",
            Self::Pink => "pink",
            Self::Purple => "purple",
            Self::Orange => "orange",
        }
    }
}

impl TryFrom<&str> for HighlightColor {
    type Error = String;

    fn try_from(value: &str) -> Result<Self, Self::Error> {
        match value {
            "yellow" => Ok(Self::Yellow),
            "green" => Ok(Self::Green),
            "blue" => Ok(Self::Blue),
            "pink" => Ok(Self::Pink),
            "purple" => Ok(Self::Purple),
            "orange" => Ok(Self::Orange),
            _ => Err(format!("unknown highlight color: {value}")),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct UserHighlight {
    pub id: i64,
    pub repository_id: i64,
    pub relative_path: String,
    pub kind: HighlightKind,
    pub color: HighlightColor,
    pub exact_text: String,
    pub prefix: String,
    pub suffix: String,
    pub start_offset: usize,
    pub end_offset: usize,
    pub source_hash: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CreateHighlightInput {
    pub repository_id: i64,
    pub relative_path: String,
    pub kind: HighlightKind,
    pub color: HighlightColor,
    pub exact_text: String,
    pub prefix: String,
    pub suffix: String,
    pub start_offset: usize,
    pub end_offset: usize,
    pub source_hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct UpdateHighlightColorInput {
    pub repository_id: i64,
    pub highlight_id: i64,
    pub color: HighlightColor,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct HighlightIdInput {
    pub repository_id: i64,
    pub highlight_id: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ReadAttachmentInput {
    pub repository_id: i64,
    pub relative_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LoadAttachmentInput {
    pub repository_id: i64,
    pub document_path: String,
    pub target: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AttachmentContent {
    pub repository_id: i64,
    pub relative_path: String,
    pub mime: String,
    pub data_base64: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Citation {
    pub path: String,
    pub heading: Option<String>,
    pub block_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MarkdownEmbed {
    pub start: usize,
    pub end: usize,
    pub target: Citation,
    pub alias: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MarkdownHighlight {
    pub start: usize,
    pub end: usize,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MarkdownBlockId {
    pub line: usize,
    pub id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PropertySpan {
    pub start: usize,
    pub end: usize,
    pub properties: BTreeMap<String, String>,
    pub raw: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ParseDiagnostic {
    pub offset: usize,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ParsedMarkdown {
    pub normalized: String,
    pub embeds: Vec<MarkdownEmbed>,
    pub highlights: Vec<MarkdownHighlight>,
    pub block_ids: Vec<MarkdownBlockId>,
    pub property_spans: Vec<PropertySpan>,
    pub diagnostics: Vec<ParseDiagnostic>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ParseMarkdownInput {
    pub markdown: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GitStatusResult {
    pub dirty: bool,
    pub entries: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GitSyncInput {
    pub repository_id: i64,
    pub remote: Option<String>,
    pub branch: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum GitSyncStatus {
    UpToDate,
    Synced,
    Dirty,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GitSyncOutcome {
    pub status: GitSyncStatus,
    pub ahead: u32,
    pub behind: u32,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CorrectionState {
    Open,
    Accepted,
    Rejected,
}

impl CorrectionState {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Open => "open",
            Self::Accepted => "accepted",
            Self::Rejected => "rejected",
        }
    }
}

impl TryFrom<&str> for CorrectionState {
    type Error = String;

    fn try_from(value: &str) -> Result<Self, Self::Error> {
        match value {
            "open" => Ok(Self::Open),
            "accepted" => Ok(Self::Accepted),
            "rejected" => Ok(Self::Rejected),
            _ => Err(format!("unknown correction state: {value}")),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CorrectionAction {
    Accept,
    Reject,
    Reopen,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Correction {
    pub id: i64,
    pub repository_id: i64,
    pub citation: Citation,
    pub original_text: String,
    pub replacement_text: String,
    pub reason: String,
    pub state: CorrectionState,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CreateCorrectionInput {
    pub repository_id: i64,
    pub citation: Citation,
    pub original_text: String,
    pub replacement_text: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TransitionCorrectionInput {
    pub correction_id: i64,
    pub action: CorrectionAction,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ListCorrectionsInput {
    pub repository_id: Option<i64>,
    pub status: Option<CorrectionState>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ChoiceQuestion {
    pub id: i64,
    pub prompt: String,
    pub choices: Vec<String>,
    pub correct_index: usize,
    pub explanation: String,
    pub citation: Citation,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CreateQuestionInput {
    pub prompt: String,
    pub choices: Vec<String>,
    pub correct_index: usize,
    pub explanation: String,
    pub citation: Citation,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SubmitAttemptInput {
    pub question_id: i64,
    pub selected_index: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AttemptResult {
    pub attempt_id: i64,
    pub question_id: i64,
    pub selected_index: usize,
    pub correct_index: usize,
    pub is_correct: bool,
    pub attempted_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct QuizStats {
    pub total_attempts: u64,
    pub correct_attempts: u64,
    pub accuracy: f64,
    pub attempted_questions: u64,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ReasoningEffort {
    Low,
    #[default]
    Medium,
    High,
    Xhigh,
    Max,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AiConfig {
    pub base_url: String,
    pub model: String,
    #[serde(default)]
    pub reasoning_effort: ReasoningEffort,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TestAiConnectionInput {
    pub config: AiConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AiConnectionTestResult {
    pub model: String,
    pub latency_ms: u64,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SaveApiKeyInput {
    pub api_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ApiKeyStatus {
    pub configured: bool,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CloseBehavior {
    #[default]
    Quit,
    MinimizeToTray,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SetCloseBehaviorInput {
    pub behavior: CloseBehavior,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CloseBehaviorStatus {
    pub behavior: CloseBehavior,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct QuestionBankBounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ShowQuestionBankInput {
    pub url: String,
    pub bounds: QuestionBankBounds,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SetQuestionBankBoundsInput {
    pub bounds: QuestionBankBounds,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct NotesSource {
    pub citation: Citation,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GenerateNotesInput {
    pub config: AiConfig,
    pub topic: String,
    pub sources: Vec<NotesSource>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct GeneratedNote {
    pub title: String,
    pub markdown: String,
    pub citations: Vec<Citation>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VerifyAnswerInput {
    pub config: AiConfig,
    pub question: String,
    pub answer: String,
    pub sources: Vec<NotesSource>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct VerificationResult {
    pub notes_assessment: String,
    pub external_assessment: String,
    pub verdict: String,
    pub citations: Vec<Citation>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AssistantRequestKind {
    Question,
    Exercise,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct QuestionImage {
    pub name: String,
    pub mime: String,
    pub data_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AnswerQuestionInput {
    pub repository_id: i64,
    pub config: AiConfig,
    pub kind: AssistantRequestKind,
    pub text: String,
    #[serde(default)]
    pub images: Vec<QuestionImage>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct AnswerQuestionResult {
    pub verdict: String,
    pub notes_answer: String,
    #[serde(default)]
    pub notes_answer_zh: String,
    pub llm_supplement: Option<String>,
    #[serde(default)]
    pub llm_supplement_zh: Option<String>,
    pub citations: Vec<Citation>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ListAssistantHistoryInput {
    pub repository_id: i64,
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AssistantHistoryEntry {
    pub id: i64,
    pub repository_id: i64,
    pub kind: AssistantRequestKind,
    pub question_text: String,
    pub image_count: u32,
    pub result: AnswerQuestionResult,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Formula {
    pub id: i64,
    pub repository_id: i64,
    pub relative_path: String,
    pub heading: Option<String>,
    pub marker_index: i64,
    pub source_markdown: String,
    pub source_hash: String,
    pub ai_markdown: Option<String>,
    pub ai_model: Option<String>,
    pub enriched_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ListFormulasInput {
    pub repository_id: i64,
    pub scope: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EnrichFormulasAiInput {
    pub repository_id: i64,
    pub scope: String,
    pub config: AiConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FormulaEnrichReport {
    pub total: usize,
    pub completed: usize,
    pub remaining: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GenerateDailyFocusInput {
    pub repository_id: i64,
    pub scope: String,
    pub config: AiConfig,
    #[serde(default)]
    pub force: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ListDailyFocusHistoryInput {
    pub repository_id: i64,
    pub scope: String,
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct DailyFocusItem {
    pub title: String,
    pub summary: String,
    #[serde(default)]
    pub title_zh: String,
    #[serde(default)]
    pub summary_zh: String,
    pub citations: Vec<Citation>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct DailyFocusResult {
    pub date: String,
    pub items: Vec<DailyFocusItem>,
}
