import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { createPreviewBackend } from '../preview/backend'

function renderApp(backend = createPreviewBackend()) {
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => window.setTimeout(() => callback(performance.now()), 0))
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((handle) => window.clearTimeout(handle))
  return { backend, ...render(<App backend={backend} />) }
}

async function openFormulasTab(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText('CFA Notes (preview)')
  await user.click(screen.getByRole('button', { name: '考点速查' }))
  await screen.findByRole('heading', { name: '考点速查' })
}

async function selectFormulaScope(user: ReturnType<typeof userEvent.setup>, scope: string) {
  await user.click(screen.getByRole('button', { name: '考点 CFA Level' }))
  await user.click(screen.getByRole('option', { name: scope }))
}

describe('FormulaView', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('defaults to CFA L2, sends the scope, and shows one subject per page', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    const listDocuments = vi.spyOn(backend, 'listDocuments')
    const listFormulas = vi.spyOn(backend, 'listFormulas')
    const { container } = renderApp(backend)
    await openFormulasTab(user)

    expect(await screen.findByRole('button', { name: '考点 CFA Level' })).toHaveTextContent('CFA L2')
    expect(listDocuments).toHaveBeenCalledWith({ repository_id: 1 })
    expect(listFormulas).toHaveBeenCalledWith({ repository_id: 1, scope: 'CFA L2' })
    expect(await screen.findByRole('heading', { name: 'Time Value of Money', level: 2 })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Equity Investments', level: 2 })).not.toBeInTheDocument()
    expect(screen.getByText('Compounding')).toBeInTheDocument()
    expect(screen.getAllByRole('status').some((element) => element.textContent?.includes('第 1 / 2 科'))).toBe(true)
    await waitFor(() => expect(container.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(2))
    expect(screen.getAllByRole('button', { name: '来源：CFA L2/Quantitative Methods/Time Value of Money.md#Compounding' })).toHaveLength(2)

    await user.click(screen.getByRole('button', { name: '下一科' }))
    expect(await screen.findByRole('heading', { name: 'Equity Investments', level: 2 })).toBeInTheDocument()
    expect(screen.queryByText('Compounding')).not.toBeInTheDocument()
    expect(screen.getAllByRole('status').some((element) => element.textContent?.includes('第 2 / 2 科'))).toBe(true)
    expect(await screen.findByText('Buy')).toBeInTheDocument()
    expect(screen.getByText('Buy').tagName).toBe('MARK')
    await waitFor(() => expect(container.querySelector('img[alt="pic_cf_build_up.png"]')).toBeInTheDocument())
  })

  it('switches to CFA L3 and excludes neighboring scope prefixes', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    const listFormulas = vi.spyOn(backend, 'listFormulas')
    renderApp(backend)
    await openFormulasTab(user)

    await selectFormulaScope(user, 'CFA L3')
    expect(await screen.findByRole('heading', { name: 'Portfolio Management', level: 2 })).toBeInTheDocument()
    expect(listFormulas).toHaveBeenLastCalledWith({ repository_id: 1, scope: 'CFA L3' })
    expect(screen.queryByText('Compounding')).not.toBeInTheDocument()
    expect(screen.queryByText('$x = 0$')).not.toBeInTheDocument()
  })

  it('supports keyboard navigation in the custom scope menu', async () => {
    const user = userEvent.setup()
    renderApp()
    await openFormulasTab(user)

    const trigger = await screen.findByRole('button', { name: '考点 CFA Level' })
    trigger.focus()
    await user.keyboard('{ArrowDown}')
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('listbox', { name: '考点 CFA Level' })).toBeInTheDocument()
    await user.keyboard('{ArrowDown}{Enter}')

    expect(trigger).toHaveTextContent('CFA L3')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger).toHaveFocus()
  })

  it('ignores a stale formula response after switching scope', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    const originalList = backend.listFormulas
    let resolveL2: ((value: Awaited<ReturnType<typeof originalList>>) => void) | undefined
    backend.listFormulas = vi.fn((input) => input.scope === 'CFA L2'
      ? new Promise<Awaited<ReturnType<typeof originalList>>>((resolve) => { resolveL2 = resolve })
      : originalList(input))
    renderApp(backend)
    await openFormulasTab(user)

    await screen.findByRole('button', { name: '考点 CFA Level' })
    await selectFormulaScope(user, 'CFA L3')
    expect(await screen.findByRole('heading', { name: 'Portfolio Management', level: 2 })).toBeInTheDocument()
    resolveL2?.([{ id: 99, repository_id: 1, relative_path: 'CFA L2/Stale.md', heading: 'Stale', marker_index: 0, source_markdown: '- stale formula', source_hash: 'stale', ai_markdown: null, ai_model: null, enriched_at: null, created_at: 0, updated_at: 0 }])
    await waitFor(() => expect(screen.queryByText('Stale')).not.toBeInTheDocument())
    expect(screen.getByRole('heading', { name: 'Portfolio Management', level: 2 })).toBeInTheDocument()
  })

  it('does not refresh or report a stale AI completion after switching scope', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    backend.apiKeyStatus = async () => ({ configured: true })
    let resolveEnrich: ((value: Awaited<ReturnType<typeof backend.enrichFormulasAi>>) => void) | undefined
    backend.enrichFormulasAi = vi.fn(() => new Promise<Awaited<ReturnType<typeof backend.enrichFormulasAi>>>((resolve) => { resolveEnrich = resolve }))
    const listFormulas = vi.spyOn(backend, 'listFormulas')
    renderApp(backend)
    await openFormulasTab(user)

    await user.click(screen.getByRole('button', { name: 'AI 补全考点' }))
    await waitFor(() => expect(backend.enrichFormulasAi).toHaveBeenCalledWith(expect.objectContaining({ repository_id: 1, scope: 'CFA L2' })))
    await selectFormulaScope(user, 'CFA L3')
    expect(await screen.findByRole('heading', { name: 'Portfolio Management', level: 2 })).toBeInTheDocument()
    resolveEnrich?.({ total: 3, completed: 3, remaining: 0 })

    await waitFor(() => expect(screen.queryByText(/AI 补全完成/)).not.toBeInTheDocument())
    expect(screen.getByRole('heading', { name: 'Portfolio Management', level: 2 })).toBeInTheDocument()
    expect(listFormulas.mock.calls.filter(([input]) => input.scope === 'CFA L2')).toHaveLength(1)
  })

  it('filters formulas by source, AI text, heading, and document name', async () => {
    const user = userEvent.setup()
    renderApp()
    await openFormulasTab(user)

    await user.selectOptions(screen.getByRole('combobox', { name: '选择科目' }), 'CFA L2/Equity Investments.md')
    const searchbox = screen.getByRole('searchbox', { name: '搜索考点' })
    await user.type(searchbox, 'ROE')
    expect(await screen.findByRole('heading', { name: 'Equity Investments', level: 2 })).toBeInTheDocument()
    expect(screen.queryByText('Compounding')).not.toBeInTheDocument()

    await user.clear(searchbox)
    await user.type(searchbox, '不存在的关键词')
    expect(await screen.findByText('当前科目没有匹配的考点。')).toBeInTheDocument()
  })

  it('masks formulas in self-test mode and reveals a card', async () => {
    const user = userEvent.setup()
    renderApp()
    await openFormulasTab(user)

    await user.click(screen.getByRole('switch', { name: /遮挡自测/ }))
    expect(screen.getAllByRole('button', { name: '显示被遮挡的考点' })).toHaveLength(2)
    await user.click(screen.getAllByRole('button', { name: '显示被遮挡的考点' })[0])
    expect(screen.getAllByRole('button', { name: '显示被遮挡的考点' })).toHaveLength(1)
  })

  it('shows a scope empty state without listing formulas', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    backend.listDocuments = vi.fn().mockResolvedValue([{ repository_id: 1, relative_path: 'README.md', title: 'README' }])
    const listFormulas = vi.spyOn(backend, 'listFormulas')
    renderApp(backend)
    await openFormulasTab(user)

    expect(await screen.findByText(/未发现一级 CFA Level 目录/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '考点 CFA Level' })).toBeDisabled()
    expect(listFormulas).not.toHaveBeenCalled()
  })

  it('keeps AI completion disabled until an API key is configured', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    const enrich = vi.spyOn(backend, 'enrichFormulasAi')
    renderApp(backend)
    await openFormulasTab(user)

    expect(screen.getByRole('button', { name: 'AI 补全考点' })).toBeDisabled()
    expect(screen.getByText(/配置 LLM API Key 后可使用 AI 补全/)).toBeInTheDocument()
    expect(enrich).not.toHaveBeenCalled()
  })

  it('runs AI completion on demand and reloads persisted content', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    backend.apiKeyStatus = async () => ({ configured: true })
    const enrich = vi.spyOn(backend, 'enrichFormulasAi')
    renderApp(backend)
    await openFormulasTab(user)

    await user.click(screen.getByRole('button', { name: 'AI 补全考点' }))
    await waitFor(() => expect(enrich).toHaveBeenCalledWith(expect.objectContaining({ repository_id: 1, scope: 'CFA L2' })))
    expect(await screen.findByText(/AI 补全完成：已整理 3 条，剩余 0 条。/)).toBeInTheDocument()
    expect(screen.getAllByText('AI 已整理')).toHaveLength(2)
  })

  it('renders mock/practice-pack knowledge points alongside formulas', async () => {
    const user = userEvent.setup()
    renderApp()
    await openFormulasTab(user)

    await selectFormulaScope(user, 'CFA L3')
    expect(await screen.findByRole('heading', { name: 'Portfolio Management', level: 2 })).toBeInTheDocument()
    // The `cfa-mock`-extracted entry renders under its own heading, in addition
    // to the existing Asset Allocation formula.
    expect(screen.getByRole('heading', { name: 'Rebalancing' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Asset Allocation' })).toBeInTheDocument()
    expect(await screen.findByText(/Rebalance when an asset class drifts/)).toBeInTheDocument()
  })
})
