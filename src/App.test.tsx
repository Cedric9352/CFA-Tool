import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { createPreviewBackend } from './preview/backend'
import type { Backend } from './types'

const questionBankBounds = { x: 12, y: 56, width: 960, height: 640 }

function renderApp(backend: Backend = createPreviewBackend()) {
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => window.setTimeout(() => callback(performance.now()), 0))
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((handle) => window.clearTimeout(handle))
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    ...questionBankBounds,
    top: questionBankBounds.y,
    left: questionBankBounds.x,
    right: questionBankBounds.x + questionBankBounds.width,
    bottom: questionBankBounds.y + questionBankBounds.height,
    toJSON: () => ({}),
  })
  return { backend, ...render(<App backend={backend} />) }
}

async function openPreviewDocument(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText('CFA Notes (preview)')
  await user.type(screen.getByRole('searchbox', { name: '搜索已索引笔记' }), 'present')
  await user.click(screen.getByRole('button', { name: '搜索' }))
  await user.click(await screen.findByRole('button', { name: /Time Value of Money/ }))
  await screen.findByRole('heading', { name: 'Time Value of Money', level: 1 })
}

describe('App bootstrap and library', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('shows loading until the bootstrap requests resolve in parallel', async () => {
    let resolveRepositories: ((value: Awaited<ReturnType<Backend['listRepositories']>>) => void) | undefined
    const backend = createPreviewBackend()
    const listRepositories = vi.fn(() => new Promise<Awaited<ReturnType<Backend['listRepositories']>>>((resolve) => { resolveRepositories = resolve }))
    renderApp({ ...backend, listRepositories })

    expect(screen.getByText('正在加载本地工作区…')).toBeInTheDocument()
    expect(listRepositories).toHaveBeenCalledOnce()

    await act(async () => { resolveRepositories?.([]) })
    expect(await screen.findByText(/还没有仓库/)).toBeInTheDocument()
  })

  it('renders an explicit empty repository state', async () => {
    const backend = createPreviewBackend()
    renderApp({ ...backend, listRepositories: async () => [] })
    expect(await screen.findByText(/还没有仓库/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '选择一篇 Markdown 笔记' })).toBeInTheDocument()
  })

  it('hides daily focus by default and does not mount it through shortcut 3', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    backend.apiKeyStatus = async () => ({ configured: true })
    const generateDailyFocus = vi.spyOn(backend, 'generateDailyFocus')
    renderApp(backend)
    await screen.findByText('CFA Notes (preview)')

    expect(screen.queryByRole('button', { name: '每日重点' })).not.toBeInTheDocument()
    await user.keyboard('3')
    expect(screen.getByRole('main', { name: '知识库阅读区' })).toBeVisible()
    expect(generateDailyFocus).not.toHaveBeenCalled()
  })

  it('shows daily focus after enabling and saving it in settings', async () => {
    const user = userEvent.setup()
    renderApp()
    await screen.findByText('CFA Notes (preview)')
    await user.click(screen.getByRole('button', { name: '设置' }))

    const toggle = screen.getByRole('switch', { name: '显示每日重点' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    await user.click(toggle)
    await user.click(screen.getByRole('button', { name: '保存本地设置' }))

    expect(screen.getByRole('button', { name: '每日重点' })).toBeInTheDocument()
    expect(localStorage.getItem('cfa-local-study-settings-v1')).toContain('"show_daily_focus":true')
  })

  it('adds a repository through the backend', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    const addRepository = vi.spyOn(backend, 'addRepository')
    renderApp(backend)
    await screen.findByText('CFA Notes (preview)')

    await user.click(screen.getByRole('button', { name: '添加仓库' }))
    await user.clear(screen.getByLabelText('名称'))
    await user.type(screen.getByLabelText('名称'), 'Second Vault')
    await user.clear(screen.getByLabelText('本地路径'))
    await user.type(screen.getByLabelText('本地路径'), 'D:/notes')
    await user.click(screen.getByRole('button', { name: '添加本地仓库' }))

    await waitFor(() => expect(addRepository).toHaveBeenCalledWith({ name: 'Second Vault', path: 'D:/notes' }))
    expect(await screen.findByRole('option', { name: 'Second Vault' })).toBeInTheDocument()
  })

  it('keeps an empty platform notes suggestion empty and uses cross-platform copy', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    backend.defaultNotesPath = async () => ''
    renderApp(backend)
    await screen.findByText('CFA Notes (preview)')

    await user.click(screen.getByRole('button', { name: '添加仓库' }))
    expect(screen.getByLabelText('本地路径')).toHaveValue('')
    expect(screen.getByLabelText('本地路径')).toHaveAttribute('placeholder', '输入 notes 仓库的绝对路径')
    expect(screen.queryByText('D:/work/ai-work/documents/cfa-notes')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '设置' }))
    expect(screen.getByText('未发现同级 notes 目录，请手动输入')).toBeInTheDocument()
  })

  it('restores the last reading position after switching to the question bank and back', async () => {
    const user = userEvent.setup()
    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({
      question_bank: { name: 'Practice Portal', url: 'https://practice.example.com' },
    }))
    const preview = createPreviewBackend()
    const backend: Backend = { ...preview, mode: 'tauri' }
    const showQuestionBank = vi.spyOn(backend, 'showQuestionBank')
    renderApp(backend)
    await openPreviewDocument(user)

    const reader = screen.getByRole('main', { name: '知识库阅读区' })
    Object.defineProperty(reader, 'scrollTop', { value: 640, writable: true, configurable: true })
    fireEvent.scroll(reader)

    await user.click(screen.getByRole('button', { name: 'Practice Portal' }))
    await waitFor(() => expect(showQuestionBank).toHaveBeenCalled())
    // WKWebView may reset a display:none scroll container after React has
    // already saved the last user-generated scroll event.
    reader.scrollTop = 0

    await user.click(screen.getByRole('button', { name: '知识库' }))
    expect(screen.getByRole('main', { name: '知识库阅读区' })).toBeVisible()
    expect(reader.scrollTop).toBe(640)
  })

  it('switches to the configured question bank tab, shows it, and hides it when leaving', async () => {
    const user = userEvent.setup()
    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({
      ui: { show_daily_focus: true },
      question_bank: { name: 'Practice Portal', url: 'https://practice.example.com' },
    }))
    const preview = createPreviewBackend()
    const backend: Backend = { ...preview, mode: 'tauri' }
    const showQuestionBank = vi.spyOn(backend, 'showQuestionBank')
    const hideQuestionBank = vi.spyOn(backend, 'hideQuestionBank')
    renderApp(backend)
    await screen.findByText('CFA Notes (preview)')

    await user.click(screen.getByRole('button', { name: 'Practice Portal' }))

    await waitFor(() => expect(showQuestionBank).toHaveBeenCalledWith({
      url: 'https://practice.example.com',
      bounds: questionBankBounds,
    }))
    expect(screen.getByRole('main', { name: '题库' })).toBeVisible()

    hideQuestionBank.mockClear()
    await user.click(screen.getByRole('button', { name: '每日重点' }))
    await waitFor(() => expect(hideQuestionBank).toHaveBeenCalled())
    expect(await screen.findByRole('heading', { name: '每日重点' })).toBeInTheDocument()
  })

  it('shows a styled credential dialog while hiding the question bank WebView', async () => {
    const user = userEvent.setup()
    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({
      question_bank: { name: 'Practice Portal', url: 'https://practice.example.com' },
    }))
    const confirm = vi.spyOn(window, 'confirm')
    const preview = createPreviewBackend()
    let resolveCredentialStatus: ((value: Awaited<ReturnType<Backend['questionBankCredentialStatus']>>) => void) | undefined
    const backend: Backend = {
      ...preview,
      mode: 'tauri',
      questionBankCredentialStatus: vi.fn(() => new Promise<Awaited<ReturnType<Backend['questionBankCredentialStatus']>>>((resolve) => { resolveCredentialStatus = resolve })),
      saveQuestionBankCredential: vi.fn().mockResolvedValue({ configured: true, prompt: 'none' }),
    }
    const showQuestionBank = vi.spyOn(backend, 'showQuestionBank')
    const hideQuestionBank = vi.spyOn(backend, 'hideQuestionBank')
    renderApp(backend)
    await screen.findByText('CFA Notes (preview)')

    await user.click(screen.getByRole('button', { name: 'Practice Portal' }))
    await waitFor(() => expect(showQuestionBank).toHaveBeenCalledOnce())
    await act(async () => resolveCredentialStatus?.({ configured: false, prompt: 'save' }))

    const dialog = await screen.findByRole('dialog', { name: '保存题库登录信息？' })
    expect(within(dialog).getByText(/后续登录页会自动填入账号和密码/)).toBeInTheDocument()
    expect(within(dialog).getByText(/不会将密码发送到 AI 服务/)).toBeInTheDocument()
    expect(hideQuestionBank).toHaveBeenCalledTimes(2)
    expect(hideQuestionBank.mock.invocationCallOrder[1]).toBeGreaterThan(showQuestionBank.mock.invocationCallOrder[0])
    expect(showQuestionBank).toHaveBeenCalledOnce()
    expect(confirm).not.toHaveBeenCalled()

    await user.click(within(dialog).getByRole('button', { name: '保存' }))
    await waitFor(() => expect(backend.saveQuestionBankCredential).toHaveBeenCalledWith())
    await waitFor(() => expect(showQuestionBank).toHaveBeenCalledTimes(2))

    expect(vi.mocked(backend.saveQuestionBankCredential).mock.invocationCallOrder[0]).toBeGreaterThan(hideQuestionBank.mock.invocationCallOrder[1])
    expect(showQuestionBank.mock.invocationCallOrder[1]).toBeGreaterThan(vi.mocked(backend.saveQuestionBankCredential).mock.invocationCallOrder[0])
    expect(showQuestionBank).toHaveBeenLastCalledWith({
      url: 'https://practice.example.com',
      bounds: questionBankBounds,
    })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/密码/)).not.toBeInTheDocument()
  })

  it('hides a stale question bank after show resolves following tab leave', async () => {
    const user = userEvent.setup()
    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({
      question_bank: { name: 'Practice Portal', url: 'https://practice.example.com' },
    }))
    let resolveShow: (() => void) | undefined
    const preview = createPreviewBackend()
    const backend: Backend = {
      ...preview,
      mode: 'tauri',
      showQuestionBank: vi.fn(() => new Promise<void>((resolve) => { resolveShow = resolve })),
    }
    const hideQuestionBank = vi.spyOn(backend, 'hideQuestionBank')
    renderApp(backend)
    await screen.findByText('CFA Notes (preview)')

    await user.click(screen.getByRole('button', { name: 'Practice Portal' }))
    await waitFor(() => expect(backend.showQuestionBank).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: '知识库' }))
    await act(async () => resolveShow?.())

    await waitFor(() => expect(hideQuestionBank).toHaveBeenCalled())
  })

  it('routes an unconfigured question bank to settings without showing it', async () => {
    const user = userEvent.setup()
    const preview = createPreviewBackend()
    const backend: Backend = { ...preview, mode: 'tauri' }
    const showQuestionBank = vi.spyOn(backend, 'showQuestionBank')
    renderApp(backend)
    await screen.findByText('CFA Notes (preview)')

    await user.click(screen.getByRole('button', { name: '题库' }))

    expect(await screen.findByRole('heading', { name: '设置' })).toBeInTheDocument()
    expect(screen.getByText('请先在设置中配置题库 URL。')).toBeInTheDocument()
    expect(showQuestionBank).not.toHaveBeenCalled()
  })

  it('supports shortcut 4 and rebuilds the child after a saved URL change', async () => {
    const user = userEvent.setup()
    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({
      question_bank: { name: 'Practice Portal', url: 'https://a.example.com' },
    }))
    const preview = createPreviewBackend()
    const backend: Backend = { ...preview, mode: 'tauri' }
    const showQuestionBank = vi.spyOn(backend, 'showQuestionBank')
    const closeQuestionBank = vi.spyOn(backend, 'closeQuestionBank')
    renderApp(backend)
    await screen.findByText('CFA Notes (preview)')

    await user.keyboard('4')
    await waitFor(() => expect(showQuestionBank).toHaveBeenCalledWith({ url: 'https://a.example.com', bounds: questionBankBounds }))
    await user.click(screen.getByRole('button', { name: '设置' }))
    await user.clear(screen.getByLabelText('题库 URL'))
    await user.type(screen.getByLabelText('题库 URL'), 'https://b.example.com')
    await user.click(screen.getByRole('button', { name: '保存本地设置' }))

    await waitFor(() => expect(closeQuestionBank).toHaveBeenCalled())
    showQuestionBank.mockClear()
    await user.click(screen.getByRole('button', { name: 'Practice Portal' }))
    await waitFor(() => expect(showQuestionBank).toHaveBeenCalledWith({ url: 'https://b.example.com', bounds: questionBankBounds }))
  })

  it('indexes and removes a repository through the backend', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    const indexRepository = vi.spyOn(backend, 'indexRepository')
    const removeRepository = vi.spyOn(backend, 'removeRepository')
    renderApp(backend)
    await screen.findByText('CFA Notes (preview)')

    await user.click(screen.getByRole('button', { name: '索引' }))
    await waitFor(() => expect(indexRepository).toHaveBeenCalledWith({ repository_id: 1 }))
    await user.click(screen.getByRole('button', { name: '移除' }))
    await user.click(screen.getByRole('button', { name: '确认移除' }))

    await waitFor(() => expect(removeRepository).toHaveBeenCalledWith({ repository_id: 1 }))
    expect(await screen.findByText(/还没有仓库/)).toBeInTheDocument()
  })

  it('does not search an empty query and reads a selected search hit', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    const searchDocuments = vi.spyOn(backend, 'searchDocuments')
    const readDocument = vi.spyOn(backend, 'readDocument')
    renderApp(backend)
    await screen.findByText('CFA Notes (preview)')

    expect(searchDocuments).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: '搜索' }))
    expect(searchDocuments).not.toHaveBeenCalled()

    await openPreviewDocument(user)
    expect(searchDocuments).toHaveBeenCalledWith({ repository_id: 1, query: 'present', limit: 50 })
    expect(readDocument).toHaveBeenCalledWith({ repository_id: 1, relative_path: 'CFA L2/Quantitative Methods/Time Value of Money.md' })
    expect(screen.getByText('CFA L2/Quantitative Methods/Time Value of Money.md#Compounding^frequency-rule')).toBeInTheDocument()
    expect(screen.getByText(/Match the/)).toBeInTheDocument()
  })

  it('preserves the knowledge-base scroll position across tab switches', async () => {
    const user = userEvent.setup()
    renderApp()
    await openPreviewDocument(user)

    const reader = screen.getByRole('main', { name: '知识库阅读区' })
    reader.scrollTop = 420
    fireEvent.scroll(reader)
    await user.click(screen.getByRole('button', { name: '学习助手' }))
    expect(reader).toHaveClass('hidden')

    await user.click(screen.getByRole('button', { name: '知识库' }))
    expect(screen.getByRole('main', { name: '知识库阅读区' })).toBe(reader)
    expect(reader).toHaveClass('block')
    expect(reader.scrollTop).toBe(420)
  })

  it('preserves the formula scroll position when returning from the question bank', async () => {
    const user = userEvent.setup()
    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({
      question_bank: { name: 'Practice Portal', url: 'https://practice.example.com' },
    }))
    const preview = createPreviewBackend()
    renderApp({ ...preview, mode: 'tauri' })
    await screen.findByText('CFA Notes (preview)')

    await user.click(screen.getByRole('button', { name: '考点速查' }))
    await screen.findByRole('heading', { name: 'Time Value of Money', level: 2 })
    const formulas = screen.getByRole('main', { name: '考点速查区' })
    formulas.scrollTop = 560
    fireEvent.scroll(formulas)

    await user.click(screen.getByRole('button', { name: 'Practice Portal' }))
    expect(formulas).toHaveClass('hidden')
    formulas.scrollTop = 0

    await user.click(screen.getByRole('button', { name: '考点速查' }))
    expect(screen.getByRole('main', { name: '考点速查区' })).toBe(formulas)
    expect(formulas).toHaveClass('block')
    expect(formulas.scrollTop).toBe(560)
  })

  it('keeps citation targets unique after an ordinary document open', async () => {
    const user = userEvent.setup()
    renderApp()
    await screen.findByText('CFA Notes (preview)')

    const searchbox = screen.getByRole('searchbox', { name: '搜索已索引笔记' })
    await user.type(searchbox, 'present')
    await user.click(screen.getByRole('button', { name: '搜索' }))
    await user.click(await screen.findByRole('button', { name: /Time Value of Money/ }))

    const blockAnchor = await screen.findByLabelText('块锚点 frequency-rule')
    await waitFor(() => expect(blockAnchor).toHaveClass('citation-target-flash'))
    blockAnchor.classList.remove('citation-target-flash')

    await user.clear(searchbox)
    await user.click(await screen.findByRole('button', { name: 'Time Value of Money' }))
    await user.type(searchbox, 'present')
    await user.click(screen.getByRole('button', { name: '搜索' }))
    await user.click(await screen.findByRole('button', { name: /Time Value of Money/ }))

    const refreshedBlockAnchor = await screen.findByLabelText('块锚点 frequency-rule')
    await waitFor(() => expect(refreshedBlockAnchor).toHaveClass('citation-target-flash'))
  })

  it('syncs, indexes, and refreshes the active search', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    const sync = vi.spyOn(backend, 'gitSync')
    const index = vi.spyOn(backend, 'indexRepository')
    const search = vi.spyOn(backend, 'searchDocuments')
    renderApp(backend)
    await screen.findByText('CFA Notes (preview)')
    await user.type(screen.getByRole('searchbox'), 'present')
    await user.click(screen.getByRole('button', { name: '搜索' }))
    await screen.findByRole('button', { name: /Time Value of Money/ })
    search.mockClear()

    await user.click(screen.getByRole('button', { name: /同步/ }))

    await waitFor(() => expect(sync).toHaveBeenCalledWith({ repository_id: 1, remote: null, branch: null }))
    expect(index).toHaveBeenCalledWith({ repository_id: 1 })
    expect(search).toHaveBeenCalledWith({ repository_id: 1, query: 'present', limit: 50 })
  })
})

describe('App feature workflows', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('answers a pasted exercise with separated notes and model sections', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    backend.apiKeyStatus = async () => ({ configured: true })
    const answerQuestion = vi.spyOn(backend, 'answerQuestion')
    renderApp(backend)
    await screen.findByText('CFA Notes (preview)')

    await user.click(screen.getByRole('button', { name: '学习助手' }))
    await user.type(screen.getByLabelText('题目'), 'A bond question with several choices')
    await user.click(screen.getByRole('button', { name: '基于笔记回答' }))

    expect(await screen.findByRole('heading', { name: '笔记依据' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '模型补充' })).toBeInTheDocument()
    expect(screen.getByText('非笔记来源，仅限 CFA 相关知识')).toBeInTheDocument()
    expect(answerQuestion).toHaveBeenCalledWith(expect.objectContaining({ repository_id: 1, kind: 'exercise', text: 'A bond question with several choices' }))
  })

  it('switches bilingual answers and restores persisted history after citation navigation', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    backend.apiKeyStatus = async () => ({ configured: true })
    renderApp(backend)
    await screen.findByText('CFA Notes (preview)')

    await user.click(screen.getByRole('button', { name: '学习助手' }))
    await user.click(screen.getByRole('tab', { name: '提问' }))
    await user.type(screen.getByLabelText('问题'), 'Why does duration matter?')
    await user.click(screen.getByRole('button', { name: '基于笔记回答' }))

    expect(await screen.findByText(/首先为 Why does duration matter/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'English' }))
    expect(await screen.findByText(/Start by matching the interest-rate frequency/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '中文' }))

    await user.click(screen.getByRole('button', { name: /来源：/ }))
    await user.click(screen.getByRole('button', { name: '学习助手' }))
    await user.click(screen.getByRole('tab', { name: '历史' }))
    expect(await screen.findByText('Why does duration matter?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '查看回答' }))
    expect(await screen.findByText(/首先为 Why does duration matter/)).toBeInTheDocument()
  })

  it('supports free questions and correction transitions', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    backend.apiKeyStatus = async () => ({ configured: true })
    const answerQuestion = vi.spyOn(backend, 'answerQuestion')
    const transition = vi.spyOn(backend, 'transitionCorrection')
    renderApp(backend)
    await openPreviewDocument(user)
    await user.click(screen.getByRole('button', { name: '学习助手' }))

    await user.click(screen.getByRole('tab', { name: '提问' }))
    await user.type(screen.getByLabelText('问题'), 'Why does duration matter?')
    await user.click(screen.getByRole('button', { name: '基于笔记回答' }))
    await waitFor(() => expect(answerQuestion).toHaveBeenCalledWith(expect.objectContaining({ kind: 'question' })))

    await user.click(screen.getByRole('tab', { name: '勘误' }))
    await user.type(screen.getByLabelText('原文'), 'old')
    await user.type(screen.getByLabelText('替换文本'), 'new')
    await user.type(screen.getByLabelText('原因'), 'incorrect')
    await user.click(screen.getByRole('button', { name: '创建开放勘误' }))
    expect(await screen.findByText('开放')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '接受' }))
    expect(transition).toHaveBeenCalledWith(expect.objectContaining({ action: 'accept' }))
    expect(await screen.findByText('已接受')).toBeInTheDocument()
  })

  it('loads ten daily focus items and can regenerate them', async () => {
    const user = userEvent.setup()
    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({ ui: { show_daily_focus: true } }))
    const backend = createPreviewBackend()
    backend.apiKeyStatus = async () => ({ configured: true })
    const generateDailyFocus = vi.spyOn(backend, 'generateDailyFocus')
    renderApp(backend)
    await screen.findByText('CFA Notes (preview)')

    await user.click(screen.getByRole('button', { name: '每日重点' }))
    expect(await screen.findByText('CFA L2 每日重点 10')).toBeInTheDocument()
    expect(screen.getByText('CFA L2 10 条')).toBeInTheDocument()
    expect(screen.queryByText(/全科/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'English' }))
    expect(await screen.findByText('CFA L2 daily focus 10')).toBeInTheDocument()
    expect(generateDailyFocus).toHaveBeenCalledWith(expect.objectContaining({ scope: 'CFA L2', force: false }))
    await user.click(screen.getByRole('button', { name: '重新生成' }))
    await waitFor(() => expect(generateDailyFocus).toHaveBeenCalledWith(expect.objectContaining({ scope: 'CFA L2', force: true })))
  })

  it('shows and deletes saved question bank credentials without returning a password to React', async () => {
    const user = userEvent.setup()
    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({
      question_bank: { name: 'Practice Portal', url: 'https://practice.example.com' },
    }))
    const backend = createPreviewBackend()
    backend.questionBankCredentialStatus = vi.fn().mockResolvedValue({ configured: true, prompt: 'none' })
    backend.deleteQuestionBankCredential = vi.fn().mockResolvedValue({ configured: false, prompt: 'none' })
    renderApp(backend)
    await screen.findByText('CFA Notes (preview)')
    await user.click(screen.getByRole('button', { name: '设置' }))

    expect(await screen.findByText('状态：已保存')).toBeInTheDocument()
    expect(screen.queryByLabelText(/题库密码/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '删除登录信息' }))

    expect(backend.deleteQuestionBankCredential).toHaveBeenCalledWith({ url: 'https://practice.example.com' })
    expect(await screen.findByText('状态：未保存')).toBeInTheDocument()
    expect(screen.getByText('题库登录信息已从系统凭据存储中删除。')).toBeInTheDocument()
  })

  it('saves UI/AI settings locally and manages API key without echoing it', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    const saveApiKey = vi.spyOn(backend, 'saveApiKey')
    const setCloseBehavior = vi.spyOn(backend, 'setCloseBehavior')
    renderApp(backend)
    await screen.findByText('CFA Notes (preview)')
    await user.click(screen.getByRole('button', { name: '设置' }))

    await user.clear(screen.getByLabelText('题库名称'))
    await user.type(screen.getByLabelText('题库名称'), 'Mock Exams')
    await user.type(screen.getByLabelText('题库 URL'), 'https://practice.example.com')
    await user.clear(screen.getByLabelText('AI 模型'))
    await user.type(screen.getByLabelText('AI 模型'), 'cfa-local')
    await user.click(screen.getByRole('switch', { name: '启动时打开上次阅读' }))
    await user.click(screen.getByRole('switch', { name: '显示每日重点' }))
    await user.selectOptions(screen.getByLabelText('关闭主窗口时'), 'minimize_to_tray')
    await user.click(screen.getByRole('button', { name: '保存本地设置' }))
    await waitFor(() => expect(setCloseBehavior).toHaveBeenCalledWith({ behavior: 'minimize_to_tray' }))
    expect(localStorage.getItem('cfa-local-study-settings-v1')).toContain('cfa-local')
    expect(localStorage.getItem('cfa-local-study-settings-v1')).toContain('"auto_open_last":false')
    expect(localStorage.getItem('cfa-local-study-settings-v1')).toContain('"show_daily_focus":true')
    expect(localStorage.getItem('cfa-local-study-settings-v1')).toContain('"close_behavior":"minimize_to_tray"')
    expect(localStorage.getItem('cfa-local-study-settings-v1')).toContain('"name":"Mock Exams"')
    expect(localStorage.getItem('cfa-local-study-settings-v1')).toContain('https://practice.example.com')

    const keyInput = screen.getByLabelText('新 API Key')
    await user.type(keyInput, 'top-secret-key')
    await user.click(screen.getByRole('button', { name: '保存密钥' }))
    await waitFor(() => expect(saveApiKey).toHaveBeenCalledWith({ api_key: 'top-secret-key' }))
    expect(keyInput).toHaveValue('')
    expect(localStorage.getItem('cfa-local-study-settings-v1')).not.toContain('top-secret-key')
    expect(screen.getByText(/状态：已配置/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '删除' }))
    expect(await screen.findByText(/状态：未配置/)).toBeInTheDocument()
  })
})
