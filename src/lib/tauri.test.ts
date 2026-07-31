import { createTauriBackend } from './tauri'

const inputCalls = [
  ['addRepository', 'add_repository', { name: 'Notes', path: 'D:/notes' }],
  ['removeRepository', 'remove_repository', { repository_id: 1 }],
  ['indexRepository', 'index_repository', { repository_id: 1 }],
  ['listDocuments', 'list_documents', { repository_id: 1 }],
  ['searchDocuments', 'search_documents', { repository_id: 1, query: 'duration', limit: 10 }],
  ['readDocument', 'read_document', { repository_id: 1, relative_path: 'note.md' }],
  ['parseMarkdown', 'parse_markdown', { markdown: '# Note' }],
  ['gitStatus', 'git_status', { repository_id: 1 }],
  ['gitSync', 'git_sync', { repository_id: 1, remote: null, branch: null, fast_forward: false }],
  ['loadAttachment', 'load_attachment', { repository_id: 1, document_path: 'note.md', target: 'chart.png' }],
  ['createCorrection', 'create_correction', { repository_id: 1, citation: { path: 'note.md', heading: null, block_id: null }, original_text: 'a', replacement_text: 'b', reason: 'fix' }],
  ['transitionCorrection', 'transition_correction', { correction_id: 1, action: 'reopen' }],
  ['listCorrections', 'list_corrections', { repository_id: null, status: null }],
  ['saveApiKey', 'save_api_key', { api_key: 'secret' }],
  ['testAiConnection', 'test_ai_connection', { config: { base_url: 'http://localhost', model: 'm', reasoning_effort: 'medium' } }],
  ['generateNotes', 'generate_notes', { config: { base_url: 'http://localhost', model: 'm', reasoning_effort: 'medium' }, topic: 't', sources: [] }],
  ['verifyAnswer', 'verify_answer', { config: { base_url: 'http://localhost', model: 'm', reasoning_effort: 'medium' }, question: 'q', answer: 'a', sources: [] }],
  ['answerQuestion', 'answer_question', { repository_id: 1, config: { base_url: 'http://localhost', model: 'm', reasoning_effort: 'medium' }, kind: 'question', text: 'q', images: [] }],
  ['listAssistantHistory', 'list_assistant_history', { repository_id: 1, limit: 200 }],
  ['generateDailyFocus', 'generate_daily_focus', { repository_id: 1, config: { base_url: 'http://localhost', model: 'm', reasoning_effort: 'medium' }, force: false }],
  ['listDailyFocusHistory', 'list_daily_focus_history', { repository_id: 1, limit: 365 }],
] as const

const noInputCalls = [
  ['defaultNotesPath', 'default_notes_path'],
  ['listRepositories', 'list_repositories'],
  ['deleteApiKey', 'delete_api_key'],
  ['apiKeyStatus', 'api_key_status'],
] as const

describe('typed Tauri backend', () => {
  it.each(inputCalls)('wraps %s as invoke(command, { input })', async (method, command, input) => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    const backend = createTauriBackend(invoke)

    await (backend[method] as (value: typeof input) => Promise<unknown>)(input)

    expect(invoke).toHaveBeenCalledWith(command, { input })
  })

  it.each(noInputCalls)('wraps %s as invoke(command)', async (method, command) => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    const backend = createTauriBackend(invoke)

    await (backend[method] as () => Promise<unknown>)()

    expect(invoke).toHaveBeenCalledWith(command)
  })

  it('normalizes backend error objects', async () => {
    const backend = createTauriBackend(vi.fn().mockRejectedValue({ code: 'invalid_input', message: 'Bad path' }))
    await expect(backend.listRepositories()).rejects.toMatchObject({ code: 'invalid_input', message: 'Bad path' })
  })
})
