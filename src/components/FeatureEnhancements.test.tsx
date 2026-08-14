import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { createPreviewBackend } from '../preview/backend'

function renderApp(configure?: (backend: ReturnType<typeof createPreviewBackend>) => void) {
  const backend = createPreviewBackend()
  configure?.(backend)
  return { backend, ...render(<App backend={backend} />) }
}

async function openView(user: ReturnType<typeof userEvent.setup>, name: '学习助手' | '每日重点' | '设置') {
  await screen.findByText('CFA Notes (preview)')
  await user.click(screen.getByRole('button', { name }))
}

async function selectDailyScope(user: ReturnType<typeof userEvent.setup>, scope: string) {
  await user.click(screen.getByRole('button', { name: '每日重点 CFA Level' }))
  await user.click(screen.getByRole('option', { name: scope }))
}

describe('assistant image input', () => {
  beforeEach(() => localStorage.clear())

  it('supports selection, removal, clipboard paste, and image-only submission', async () => {
    const user = userEvent.setup()
    const { backend } = renderApp((value) => { value.apiKeyStatus = async () => ({ configured: true }) })
    const answerQuestion = vi.spyOn(backend, 'answerQuestion')
    await openView(user, '学习助手')

    const selected = new File([new Uint8Array([137, 80, 78, 71])], 'selected.png', { type: 'image/png' })
    await user.upload(screen.getByLabelText('选择题目图片'), selected)
    expect(await screen.findByText('selected.png')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '删除图片 selected.png' }))
    expect(screen.queryByText('selected.png')).not.toBeInTheDocument()

    const pasted = new File([new Uint8Array([255, 216, 255, 217])], 'pasted.jpg', { type: 'image/jpeg' })
    fireEvent.paste(screen.getByLabelText('题目'), {
      clipboardData: {
        items: [{ kind: 'file', getAsFile: () => pasted }],
      },
    })
    expect(await screen.findByText('pasted.jpg')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '基于笔记回答' }))
    await waitFor(() => expect(answerQuestion).toHaveBeenCalledWith(expect.objectContaining({
      text: '',
      images: [expect.objectContaining({ name: 'pasted.jpg', mime: 'image/jpeg', data_base64: expect.any(String) })],
    })))
  })

  it('rejects more than four images before submission', async () => {
    const user = userEvent.setup()
    const { backend } = renderApp()
    backend.apiKeyStatus = async () => ({ configured: true })
    await openView(user, '学习助手')

    const files = Array.from({ length: 5 }, (_, index) => new File(['x'], `q-${index}.png`, { type: 'image/png' }))
    await user.upload(screen.getByLabelText('选择题目图片'), files)

    expect(await screen.findByRole('alert')).toHaveTextContent('最多只能添加 4 张图片')
    expect(screen.getByRole('button', { name: '基于笔记回答' })).toBeDisabled()
  })

  it('clears assistant text and images without affecting a shown result', async () => {
    const user = userEvent.setup()
    renderApp((value) => { value.apiKeyStatus = async () => ({ configured: true }) })
    await openView(user, '学习助手')

    const clearButton = screen.getByRole('button', { name: '清空' })
    expect(clearButton).toBeDisabled()

    await user.type(screen.getByLabelText('题目'), 'duration question')
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'q.png', { type: 'image/png' })
    await user.upload(screen.getByLabelText('选择题目图片'), file)
    expect(await screen.findByText('q.png')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '基于笔记回答' }))
    expect(await screen.findByText('题图 1 张 · 引用 1 条')).toBeInTheDocument()

    await user.click(clearButton)
    expect(screen.getByLabelText('题目')).toHaveValue('')
    expect(screen.queryByText('q.png')).not.toBeInTheDocument()
    expect(screen.getByText('题图 1 张 · 引用 1 条')).toBeInTheDocument()
  })
})

describe('daily history', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({ ui: { show_daily_focus: true } }))
  })

  it('loads and searches history without an API key', async () => {
    const user = userEvent.setup()
    const { backend } = renderApp()
    const listHistory = vi.spyOn(backend, 'listDailyFocusHistory')
    await openView(user, '每日重点')

    await user.click(screen.getByRole('tab', { name: '历史' }))
    expect(await screen.findByText('历史重点：duration')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '每日重点 CFA Level' })).toHaveTextContent('CFA L2')
    expect(listHistory).toHaveBeenCalledWith({ repository_id: 1, scope: 'CFA L2', limit: 365 })

    await user.type(screen.getByRole('searchbox', { name: '搜索历史重点' }), '不存在')
    expect(screen.getByText('当前 CFA L2 没有匹配的历史重点。')).toBeInTheDocument()
    await user.clear(screen.getByRole('searchbox', { name: '搜索历史重点' }))
    await user.selectOptions(screen.getByLabelText('历史日期'), '2026-07-28')
    expect(screen.getByText('历史重点：duration')).toBeInTheDocument()
  })

  it('refreshes history after generating today focus within the selected scope', async () => {
    const user = userEvent.setup()
    const { backend } = renderApp((value) => { value.apiKeyStatus = async () => ({ configured: true }) })
    const generate = vi.spyOn(backend, 'generateDailyFocus')
    const listHistory = vi.spyOn(backend, 'listDailyFocusHistory')
    await openView(user, '每日重点')

    expect(await screen.findByText('CFA L2 每日重点 10')).toBeInTheDocument()
    expect(generate).toHaveBeenCalledWith(expect.objectContaining({ repository_id: 1, scope: 'CFA L2', force: false }))
    await waitFor(() => expect(listHistory.mock.calls.length).toBeGreaterThanOrEqual(2))
    await user.click(screen.getByRole('tab', { name: '历史' }))
    expect(await screen.findByText('CFA L2 每日重点 10')).toBeInTheDocument()
  })

  it('switches daily history and citations to CFA L3 without leaking L2 data', async () => {
    const user = userEvent.setup()
    const { backend } = renderApp()
    const listHistory = vi.spyOn(backend, 'listDailyFocusHistory')
    await openView(user, '每日重点')

    await screen.findByRole('button', { name: '每日重点 CFA Level' })
    await selectDailyScope(user, 'CFA L3')
    await user.click(screen.getByRole('tab', { name: '历史' }))
    expect(await screen.findByText('历史重点：资产配置')).toBeInTheDocument()
    expect(screen.queryByText('历史重点：duration')).not.toBeInTheDocument()
    expect(listHistory).toHaveBeenLastCalledWith({ repository_id: 1, scope: 'CFA L3', limit: 365 })
    expect(screen.getByRole('button', { name: '来源：CFA L3/Portfolio Management.md#Asset Allocation' })).toBeInTheDocument()
  })

  it('does not auto-generate or load history when no scope exists', async () => {
    const user = userEvent.setup()
    const { backend } = renderApp((value) => {
      value.apiKeyStatus = async () => ({ configured: true })
      value.listDocuments = vi.fn().mockResolvedValue([{ repository_id: 1, relative_path: 'README.md', title: 'README' }])
    })
    const generate = vi.spyOn(backend, 'generateDailyFocus')
    const listHistory = vi.spyOn(backend, 'listDailyFocusHistory')
    await openView(user, '每日重点')

    expect(await screen.findByText(/未发现一级 CFA Level 目录/)).toBeInTheDocument()
    expect(generate).not.toHaveBeenCalled()
    expect(listHistory).not.toHaveBeenCalled()
  })

  it('ignores a stale daily generation after switching scope', async () => {
    const user = userEvent.setup()
    let resolveL2: ((value: Awaited<ReturnType<ReturnType<typeof createPreviewBackend>['generateDailyFocus']>>) => void) | undefined
    const { backend } = renderApp((value) => {
      value.apiKeyStatus = async () => ({ configured: true })
      const originalGenerate = value.generateDailyFocus
      value.generateDailyFocus = vi.fn((input) => input.scope === 'CFA L2'
        ? new Promise<Awaited<ReturnType<typeof originalGenerate>>>((resolve) => { resolveL2 = resolve })
        : originalGenerate(input))
    })
    const listHistory = vi.spyOn(backend, 'listDailyFocusHistory')
    await openView(user, '每日重点')

    await screen.findByRole('button', { name: '每日重点 CFA Level' })
    await selectDailyScope(user, 'CFA L3')
    expect(await screen.findByText('CFA L3 每日重点 10')).toBeInTheDocument()
    const historyCallsBeforeStaleResolve = listHistory.mock.calls.length
    resolveL2?.({ date: '2026-07-29', items: [{ title: 'stale', summary: 'stale', title_zh: '旧 L2 结果', summary_zh: '旧结果', citations: [] }] })
    await waitFor(() => expect(screen.queryByText('旧 L2 结果')).not.toBeInTheDocument())
    expect(listHistory.mock.calls.length).toBe(historyCallsBeforeStaleResolve)
    expect(screen.getByText('CFA L3 每日重点 10')).toBeInTheDocument()
  })

  it('shows filtered/total history counts and per-date item counts', async () => {
    const user = userEvent.setup()
    renderApp()
    await openView(user, '每日重点')

    await user.click(screen.getByRole('tab', { name: '历史' }))
    expect(await screen.findByText('历史重点：duration')).toBeInTheDocument()
    expect(screen.getByText('当前 1 条 / 共 1 条')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: '2026-07-28 · 1 条' })).toBeInTheDocument()

    await user.type(screen.getByRole('searchbox', { name: '搜索历史重点' }), '不存在')
    expect(screen.getByText('当前 0 条 / 共 1 条')).toBeInTheDocument()
    expect(screen.getByText('当前 CFA L2 没有匹配的历史重点。')).toBeInTheDocument()
  })
})

describe('AI settings connection test', () => {
  beforeEach(() => localStorage.clear())

  it('uses unsaved form config, reports latency, and saves reasoning only on explicit save', async () => {
    const user = userEvent.setup()
    const { backend } = renderApp((value) => { value.apiKeyStatus = async () => ({ configured: true }) })
    const testConnection = vi.spyOn(backend, 'testAiConnection')
    await openView(user, '设置')

    await user.clear(screen.getByLabelText('AI 模型'))
    await user.type(screen.getByLabelText('AI 模型'), 'vision-model')
    await user.selectOptions(screen.getByLabelText('推理强度'), 'high')
    expect(localStorage.getItem('cfa-local-study-settings-v1')).toBeNull()

    await user.click(screen.getByRole('button', { name: '测试连接' }))
    await waitFor(() => expect(testConnection).toHaveBeenCalledWith({ config: expect.objectContaining({ model: 'vision-model', reasoning_effort: 'high' }) }))
    expect(await screen.findByText('连接成功')).toBeInTheDocument()
    expect(screen.getByText('延迟：42 ms')).toBeInTheDocument()
    expect(localStorage.getItem('cfa-local-study-settings-v1')).toBeNull()

    await user.click(screen.getByRole('button', { name: '保存本地设置' }))
    expect(localStorage.getItem('cfa-local-study-settings-v1')).toContain('"reasoning_effort":"high"')
  })

  it('disables testing without a saved key and displays backend errors', async () => {
    const user = userEvent.setup()
    const first = renderApp()
    await openView(user, '设置')
    expect(screen.getByRole('button', { name: '测试连接' })).toBeDisabled()
    first.unmount()

    renderApp((backend) => {
      backend.apiKeyStatus = async () => ({ configured: true })
      backend.testAiConnection = vi.fn().mockRejectedValue(new Error('model does not support reasoning_effort'))
    })
    await openView(user, '设置')
    await user.click(screen.getByRole('button', { name: '测试连接' }))
    expect(await screen.findByText('model does not support reasoning_effort')).toBeInTheDocument()
  })

  it('right-aligns the connection test column and keeps AI controls accessible by label', async () => {
    const user = userEvent.setup()
    renderApp((value) => { value.apiKeyStatus = async () => ({ configured: true }) })
    await openView(user, '设置')

    const container = screen.getByTestId('connection-test')
    const button = screen.getByRole('button', { name: '测试连接' })
    expect(container).toHaveClass('items-end')
    expect(container).toContainElement(button)
    expect(container.parentElement).toHaveClass('sm:w-80')
    expect(button).toHaveClass('sm:w-48')

    expect(screen.getByLabelText('AI 服务地址')).toHaveAttribute('id', 'ai-base-url')
    expect(screen.getByLabelText('AI 模型')).toHaveAttribute('id', 'ai-model')
    expect(screen.getByLabelText('推理强度')).toHaveAttribute('id', 'ai-reasoning-effort')
    expect(screen.getByLabelText('每日目标分钟数')).toHaveAttribute('id', 'daily-goal')
    expect(screen.getByLabelText('服务地址')).toBe(screen.getByLabelText('AI 服务地址'))
    expect(screen.getByLabelText('模型')).toBe(screen.getByLabelText('AI 模型'))
    expect(screen.getByLabelText('每日目标')).toBe(screen.getByLabelText('每日目标分钟数'))
  })

  it('clears the connection result when an AI setting changes', async () => {
    const user = userEvent.setup()
    renderApp((value) => { value.apiKeyStatus = async () => ({ configured: true }) })
    await openView(user, '设置')

    await user.click(screen.getByRole('button', { name: '测试连接' }))
    expect(await screen.findByText('连接成功')).toBeInTheDocument()

    await user.type(screen.getByLabelText('AI 模型'), '-v2')
    expect(screen.queryByText('连接成功')).not.toBeInTheDocument()
    expect(screen.queryByText('延迟：42 ms')).not.toBeInTheDocument()
  })
})
