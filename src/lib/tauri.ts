import { invoke as tauriInvoke } from '@tauri-apps/api/core'
import type {
  AddRepositoryInput,
  AiConnectionTestResult,
  AnswerQuestionInput,
  AnswerQuestionResult,
  AssistantHistoryEntry,
  ApiKeyStatus,
  AttachmentContent,
  Backend,
  CloseBehaviorStatus,
  CreateHighlightInput,
  HighlightIdInput,
  Correction,
  CreateCorrectionInput,
  DailyFocusResult,
  DocumentContent,
  DocumentSummary,
  EnrichFormulasAiInput,
  Formula,
  FormulaEnrichReport,
  GenerateDailyFocusInput,
  GenerateNotesInput,
  GeneratedNote,
  GitStatusResult,
  GitSyncInput,
  GitSyncOutcome,
  IndexReport,
  ListAssistantHistoryInput,
  UpdateHighlightColorInput,
  UserHighlight,
  ListCorrectionsInput,
  ListDailyFocusHistoryInput,
  ListFormulasInput,
  LoadAttachmentInput,
  ParsedMarkdown,
  ParseMarkdownInput,
  QuestionBankCredentialStatus,
  QuestionBankUrlInput,
  ReadDocumentInput,
  Repository,
  RepositoryIdInput,
  SaveApiKeyInput,
  SearchHit,
  SearchInput,
  SetCloseBehaviorInput,
  SetQuestionBankBoundsInput,
  ShowQuestionBankInput,
  TestAiConnectionInput,
  TransitionCorrectionInput,
  VerificationResult,
  VerifyAnswerInput,
} from '../types'

export type InvokeFn = <T>(command: string, args?: Record<string, unknown>) => Promise<T>

export class BackendCommandError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'BackendCommandError'
    this.code = code
  }
}

function normalizeError(error: unknown): BackendCommandError {
  if (typeof error === 'object' && error !== null && 'code' in error && 'message' in error) {
    return new BackendCommandError(String(error.code), String(error.message))
  }
  return new BackendCommandError('unknown', error instanceof Error ? error.message : String(error))
}

async function callNoInput<T>(invoke: InvokeFn, command: string): Promise<T> {
  try {
    return await invoke<T>(command)
  } catch (error) {
    throw normalizeError(error)
  }
}

async function callWithInput<T>(invoke: InvokeFn, command: string, input: unknown): Promise<T> {
  try {
    return await invoke<T>(command, { input })
  } catch (error) {
    throw normalizeError(error)
  }
}

export function createTauriBackend(invoke: InvokeFn = tauriInvoke): Backend {
  const noInput = <T>(command: string) => callNoInput<T>(invoke, command)
  const withInput = <T>(command: string, input: unknown) => callWithInput<T>(invoke, command, input)

  return {
    mode: 'tauri',
    defaultNotesPath: () => noInput<string>('default_notes_path'),
    addRepository: (input: AddRepositoryInput) => withInput<Repository>('add_repository', input),
    listRepositories: () => noInput<Repository[]>('list_repositories'),
    removeRepository: (input: RepositoryIdInput) => withInput<void>('remove_repository', input),
    indexRepository: (input: RepositoryIdInput) => withInput<IndexReport>('index_repository', input),
    listDocuments: (input: RepositoryIdInput) => withInput<DocumentSummary[]>('list_documents', input),
    searchDocuments: (input: SearchInput) => withInput<SearchHit[]>('search_documents', input),
    readDocument: (input: ReadDocumentInput) => withInput<DocumentContent>('read_document', input),
    listHighlights: (input: ReadDocumentInput) => withInput<UserHighlight[]>('list_highlights', input),
    createHighlight: (input: CreateHighlightInput) => withInput<UserHighlight>('create_highlight', input),
    updateHighlightColor: (input: UpdateHighlightColorInput) => withInput<UserHighlight>('update_highlight_color', input),
    deleteHighlight: (input: HighlightIdInput) => withInput<void>('delete_highlight', input),
    parseMarkdown: (input: ParseMarkdownInput) => withInput<ParsedMarkdown>('parse_markdown', input),
    gitStatus: (input: RepositoryIdInput) => withInput<GitStatusResult>('git_status', input),
    gitSync: (input: GitSyncInput) => withInput<GitSyncOutcome>('git_sync', input),
    loadAttachment: (input: LoadAttachmentInput) => withInput<AttachmentContent>('load_attachment', input),
    createCorrection: (input: CreateCorrectionInput) => withInput<Correction>('create_correction', input),
    transitionCorrection: (input: TransitionCorrectionInput) => withInput<Correction>('transition_correction', input),
    listCorrections: (input: ListCorrectionsInput) => withInput<Correction[]>('list_corrections', input),
    saveApiKey: (input: SaveApiKeyInput) => withInput<ApiKeyStatus>('save_api_key', input),
    deleteApiKey: () => noInput<ApiKeyStatus>('delete_api_key'),
    apiKeyStatus: () => noInput<ApiKeyStatus>('api_key_status'),
    closeBehaviorStatus: () => noInput<CloseBehaviorStatus>('close_behavior_status'),
    setCloseBehavior: (input: SetCloseBehaviorInput) => withInput<CloseBehaviorStatus>('set_close_behavior', input),
    showQuestionBank: (input: ShowQuestionBankInput) => withInput<void>('show_question_bank', input),
    setQuestionBankBounds: (input: SetQuestionBankBoundsInput) => withInput<void>('set_question_bank_bounds', input),
    hideQuestionBank: () => noInput<void>('hide_question_bank'),
    closeQuestionBank: () => noInput<void>('close_question_bank'),
    questionBankCredentialStatus: (input: QuestionBankUrlInput) => withInput<QuestionBankCredentialStatus>('question_bank_credential_status', input),
    saveQuestionBankCredential: () => noInput<QuestionBankCredentialStatus>('save_question_bank_credential'),
    dismissQuestionBankCredential: () => noInput<QuestionBankCredentialStatus>('dismiss_question_bank_credential'),
    deleteQuestionBankCredential: (input: QuestionBankUrlInput) => withInput<QuestionBankCredentialStatus>('delete_question_bank_credential', input),
    testAiConnection: (input: TestAiConnectionInput) => withInput<AiConnectionTestResult>('test_ai_connection', input),
    generateNotes: (input: GenerateNotesInput) => withInput<GeneratedNote>('generate_notes', input),
    verifyAnswer: (input: VerifyAnswerInput) => withInput<VerificationResult>('verify_answer', input),
    answerQuestion: (input: AnswerQuestionInput) => withInput<AnswerQuestionResult>('answer_question', input),
    listAssistantHistory: (input: ListAssistantHistoryInput) => withInput<AssistantHistoryEntry[]>('list_assistant_history', input),
    generateDailyFocus: (input: GenerateDailyFocusInput) => withInput<DailyFocusResult>('generate_daily_focus', input),
    listDailyFocusHistory: (input: ListDailyFocusHistoryInput) => withInput<DailyFocusResult[]>('list_daily_focus_history', input),
    listFormulas: (input: ListFormulasInput) => withInput<Formula[]>('list_formulas', input),
    enrichFormulasAi: (input: EnrichFormulasAiInput) => withInput<FormulaEnrichReport>('enrich_formulas_ai', input),
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '发生未知错误'
}
