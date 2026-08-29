export type AppView = 'library' | 'assistant' | 'daily' | 'question_bank' | 'formulas' | 'settings'

export interface CommandError {
  code: string
  message: string
}

export interface Repository {
  id: number
  name: string
  path: string
  created_at: number
  updated_at: number
}

export interface AddRepositoryInput {
  name: string
  path: string
}

export interface RepositoryIdInput {
  repository_id: number
}

export interface IndexReport {
  scanned: number
  added: number
  updated: number
  unchanged: number
  deleted: number
}

export interface SearchInput {
  repository_id: number | null
  query: string
  limit: number | null
}

export interface SearchHit {
  document_id: number
  repository_id: number
  relative_path: string
  title: string
  heading: string | null
  block_id: string | null
  excerpt: string
  score: number
}

export interface DocumentSummary {
  repository_id: number
  relative_path: string
  title: string
}

export interface ReadDocumentInput {
  repository_id: number
  relative_path: string
}

export interface LoadAttachmentInput {
  repository_id: number
  document_path: string
  target: string
}

export interface AttachmentContent {
  repository_id: number
  relative_path: string
  mime: string
  data_base64: string
  size: number
}

export interface DocumentContent {
  repository_id: number
  relative_path: string
  title: string
  content: string
  content_hash: string
  mtime_ns: number
}

export type HighlightKind = 'text' | 'formula'
export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink' | 'purple' | 'orange'

export interface UserHighlight {
  id: number
  repository_id: number
  relative_path: string
  kind: HighlightKind
  color: HighlightColor
  exact_text: string
  prefix: string
  suffix: string
  start_offset: number
  end_offset: number
  source_hash: string
  created_at: number
  updated_at: number
}

export interface CreateHighlightInput {
  repository_id: number
  relative_path: string
  kind: HighlightKind
  color: HighlightColor
  exact_text: string
  prefix: string
  suffix: string
  start_offset: number
  end_offset: number
  source_hash: string
}

export interface UpdateHighlightColorInput {
  repository_id: number
  highlight_id: number
  color: HighlightColor
}

export interface HighlightIdInput {
  repository_id: number
  highlight_id: number
}

export interface Citation {
  path: string
  heading: string | null
  block_id: string | null
}

export interface ScrollTarget {
  heading: string | null
  block_id: string | null
}

export type OpenDocumentHandler = (input: ReadDocumentInput, target?: ScrollTarget | null) => void

export interface MarkdownEmbed {
  start: number
  end: number
  target: Citation
  alias: string | null
}

export interface MarkdownHighlight {
  start: number
  end: number
  text: string
}

export interface MarkdownBlockId {
  line: number
  id: string
}

export interface PropertySpan {
  start: number
  end: number
  properties: Record<string, string>
  raw: string
}

export interface ParseDiagnostic {
  offset: number
  message: string
}

export interface MarkdownFormulaMarker {
  start: number
  end: number
  anchor: string
}

export interface ParsedMarkdown {
  normalized: string
  embeds: MarkdownEmbed[]
  highlights: MarkdownHighlight[]
  block_ids: MarkdownBlockId[]
  property_spans: PropertySpan[]
  markers?: MarkdownFormulaMarker[]
  diagnostics: ParseDiagnostic[]
}

export interface ParseMarkdownInput {
  markdown: string
}

export interface GitStatusResult {
  dirty: boolean
  entries: string[]
}

export interface GitSyncInput {
  repository_id: number
  remote: string | null
  branch: string | null
}

export type GitSyncStatus = 'up_to_date' | 'synced' | 'dirty' | 'error'

export interface GitSyncOutcome {
  status: GitSyncStatus
  ahead: number
  behind: number
  detail: string
}

export type CorrectionState = 'open' | 'accepted' | 'rejected'
export type CorrectionAction = 'accept' | 'reject' | 'reopen'

export interface Correction {
  id: number
  repository_id: number
  citation: Citation
  original_text: string
  replacement_text: string
  reason: string
  state: CorrectionState
  created_at: number
  updated_at: number
}

export interface CreateCorrectionInput {
  repository_id: number
  citation: Citation
  original_text: string
  replacement_text: string
  reason: string
}

export interface TransitionCorrectionInput {
  correction_id: number
  action: CorrectionAction
}

export interface ListCorrectionsInput {
  repository_id: number | null
  status?: CorrectionState | null
}

export type ReasoningEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export interface AiConfig {
  base_url: string
  model: string
  reasoning_effort: ReasoningEffort
}

export interface TestAiConnectionInput {
  config: AiConfig
}

export interface AiConnectionTestResult {
  model: string
  latency_ms: number
  detail: string
}

export interface SaveApiKeyInput {
  api_key: string
}

export interface ApiKeyStatus {
  configured: boolean
}

export interface NotesSource {
  citation: Citation
  content: string
}

export interface GenerateNotesInput {
  config: AiConfig
  topic: string
  sources: NotesSource[]
}

export interface GeneratedNote {
  title: string
  markdown: string
  citations: Citation[]
}

export interface VerifyAnswerInput {
  config: AiConfig
  question: string
  answer: string
  sources: NotesSource[]
}

export interface VerificationResult {
  notes_assessment: string
  external_assessment: string
  verdict: string
  citations: Citation[]
}

export type AssistantRequestKind = 'question' | 'exercise'

export interface QuestionImage {
  name: string
  mime: string
  data_base64: string
}

export interface AnswerQuestionInput {
  repository_id: number
  config: AiConfig
  kind: AssistantRequestKind
  text: string
  images: QuestionImage[]
}

export interface AnswerQuestionResult {
  verdict: 'notes_supported' | 'notes_insufficient' | 'mixed'
  notes_answer: string
  notes_answer_zh: string
  llm_supplement: string | null
  llm_supplement_zh: string | null
  citations: Citation[]
}

export interface ListAssistantHistoryInput {
  repository_id: number
  limit: number | null
}

export interface AssistantHistoryEntry {
  id: number
  repository_id: number
  kind: AssistantRequestKind
  question_text: string
  image_count: number
  result: AnswerQuestionResult
  created_at: number
}

export interface GenerateDailyFocusInput {
  repository_id: number
  scope: string
  config: AiConfig
  force: boolean
}

export interface DailyFocusItem {
  title: string
  summary: string
  title_zh: string
  summary_zh: string
  citations: Citation[]
}

export interface DailyFocusResult {
  date: string
  items: DailyFocusItem[]
}

export interface ListDailyFocusHistoryInput {
  repository_id: number
  scope: string
  limit: number | null
}

export interface Formula {
  id: number
  repository_id: number
  relative_path: string
  heading: string | null
  marker_index: number
  source_markdown: string
  source_hash: string
  ai_markdown: string | null
  ai_model: string | null
  enriched_at: number | null
  created_at: number
  updated_at: number
}

export interface ListFormulasInput {
  repository_id: number
  scope: string
}

export interface EnrichFormulasAiInput {
  repository_id: number
  scope: string
  config: AiConfig
}

export interface FormulaEnrichReport {
  total: number
  completed: number
  remaining: number
}

export type CloseBehavior = 'quit' | 'minimize_to_tray'

export interface CloseBehaviorStatus {
  behavior: CloseBehavior
}

export interface SetCloseBehaviorInput {
  behavior: CloseBehavior
}

export interface LocalUiSettings {
  theme: 'light' | 'dark' | 'system'
  font_size: 'compact' | 'comfortable' | 'large'
  reduce_motion: boolean
  daily_goal: number
  auto_open_last: boolean
  show_daily_focus: boolean
  close_behavior: CloseBehavior
}

export interface QuestionBankSettings {
  name: string
  url: string
}

export interface QuestionBankBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface ShowQuestionBankInput {
  url: string
  bounds: QuestionBankBounds
}

export interface SetQuestionBankBoundsInput {
  bounds: QuestionBankBounds
}

export type QuestionBankCredentialPrompt = 'none' | 'save' | 'update'

export interface QuestionBankCredentialStatus {
  configured: boolean
  prompt: QuestionBankCredentialPrompt
}

export interface QuestionBankUrlInput {
  url: string
}

export interface StoredSettings {
  ui: LocalUiSettings
  ai: AiConfig
  question_bank: QuestionBankSettings
}

export type BackendMode = 'tauri' | 'browser-preview'

export interface Backend {
  readonly mode: BackendMode
  defaultNotesPath(): Promise<string>
  addRepository(input: AddRepositoryInput): Promise<Repository>
  listRepositories(): Promise<Repository[]>
  removeRepository(input: RepositoryIdInput): Promise<void>
  indexRepository(input: RepositoryIdInput): Promise<IndexReport>
  listDocuments(input: RepositoryIdInput): Promise<DocumentSummary[]>
  searchDocuments(input: SearchInput): Promise<SearchHit[]>
  readDocument(input: ReadDocumentInput): Promise<DocumentContent>
  listHighlights(input: ReadDocumentInput): Promise<UserHighlight[]>
  createHighlight(input: CreateHighlightInput): Promise<UserHighlight>
  updateHighlightColor(input: UpdateHighlightColorInput): Promise<UserHighlight>
  deleteHighlight(input: HighlightIdInput): Promise<void>
  parseMarkdown(input: ParseMarkdownInput): Promise<ParsedMarkdown>
  gitStatus(input: RepositoryIdInput): Promise<GitStatusResult>
  gitSync(input: GitSyncInput): Promise<GitSyncOutcome>
  loadAttachment(input: LoadAttachmentInput): Promise<AttachmentContent>
  createCorrection(input: CreateCorrectionInput): Promise<Correction>
  transitionCorrection(input: TransitionCorrectionInput): Promise<Correction>
  listCorrections(input: ListCorrectionsInput): Promise<Correction[]>
  saveApiKey(input: SaveApiKeyInput): Promise<ApiKeyStatus>
  deleteApiKey(): Promise<ApiKeyStatus>
  apiKeyStatus(): Promise<ApiKeyStatus>
  closeBehaviorStatus(): Promise<CloseBehaviorStatus>
  setCloseBehavior(input: SetCloseBehaviorInput): Promise<CloseBehaviorStatus>
  showQuestionBank(input: ShowQuestionBankInput): Promise<void>
  setQuestionBankBounds(input: SetQuestionBankBoundsInput): Promise<void>
  hideQuestionBank(): Promise<void>
  closeQuestionBank(): Promise<void>
  questionBankCredentialStatus(input: QuestionBankUrlInput): Promise<QuestionBankCredentialStatus>
  saveQuestionBankCredential(): Promise<QuestionBankCredentialStatus>
  dismissQuestionBankCredential(): Promise<QuestionBankCredentialStatus>
  deleteQuestionBankCredential(input: QuestionBankUrlInput): Promise<QuestionBankCredentialStatus>
  testAiConnection(input: TestAiConnectionInput): Promise<AiConnectionTestResult>
  generateNotes(input: GenerateNotesInput): Promise<GeneratedNote>
  verifyAnswer(input: VerifyAnswerInput): Promise<VerificationResult>
  answerQuestion(input: AnswerQuestionInput): Promise<AnswerQuestionResult>
  listAssistantHistory(input: ListAssistantHistoryInput): Promise<AssistantHistoryEntry[]>
  generateDailyFocus(input: GenerateDailyFocusInput): Promise<DailyFocusResult>
  listDailyFocusHistory(input: ListDailyFocusHistoryInput): Promise<DailyFocusResult[]>
  listFormulas(input: ListFormulasInput): Promise<Formula[]>
  enrichFormulasAi(input: EnrichFormulasAiInput): Promise<FormulaEnrichReport>
}
