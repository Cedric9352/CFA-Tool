import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { estimateReadingMinutes } from '../lib/readingTime'
import { createPreviewBackend } from '../preview/backend'
import { Reader } from './Reader'

const document = {
  repository_id: 1,
  relative_path: 'notes/real.md',
  title: 'Real title',
  content: `# Real title\n\n${'word '.repeat(221)}`,
  content_hash: 'hash',
  mtime_ns: 1,
}

describe('Reader', () => {
  it('derives reading time from real document content and renders metadata', async () => {
    const backend = createPreviewBackend()
    render(<Reader backend={backend} document={document} loading={false} sidebarOpen onOpenSidebar={vi.fn()} />)
    expect(screen.getByRole('heading', { name: 'Real title' })).toBeInTheDocument()
    expect(screen.getAllByText('notes/real.md')).toHaveLength(2)
    expect(screen.getByText('约 2 分钟阅读')).toBeInTheDocument()
    expect(screen.getByText(/word word/)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })

  it('uses the note horizontal rule without adding a second title border', async () => {
    const backend = createPreviewBackend()
    const ruledDocument = { ...document, content: '# Real title\n\n---\n\nContent' }
    const { container } = render(<Reader backend={backend} document={ruledDocument} loading={false} sidebarOpen onOpenSidebar={vi.fn()} />)

    await waitFor(() => expect(backend.parseMarkdown).toBeDefined())
    expect(container.querySelector('article > header')).not.toHaveClass('border-b')
    expect(container.querySelectorAll('.study-prose hr')).toHaveLength(1)
  })

  it('uses backend.parseMarkdown and displays diagnostics', async () => {
    const backend = createPreviewBackend()
    backend.parseMarkdown = vi.fn().mockResolvedValue({ normalized: document.content, embeds: [], highlights: [], block_ids: [], property_spans: [], diagnostics: [{ offset: 4, message: 'unclosed highlight' }] })
    render(<Reader backend={backend} document={document} loading={false} sidebarOpen onOpenSidebar={vi.fn()} />)

    expect(backend.parseMarkdown).toHaveBeenCalledWith({ markdown: document.content })
    expect(await screen.findByRole('region', { name: 'Markdown 解析诊断' })).toHaveTextContent('字节 4：unclosed highlight')
  })

  it('opens the color toolbar and creates a persisted highlight from a text selection', async () => {
    const backend = createPreviewBackend()
    const highlightDocument = {
      ...document,
      content: '# Real title\n\nThe duration is important.',
    }
    render(<Reader backend={backend} document={highlightDocument} loading={false} sidebarOpen onOpenSidebar={vi.fn()} />)

    const paragraph = await screen.findByText('The duration is important.')
    const text = paragraph.firstChild
    expect(text).not.toBeNull()
    const range = window.document.createRange()
    range.setStart(text!, 4)
    range.setEnd(text!, 12)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    fireEvent.mouseUp(paragraph)
    const toolbar = await screen.findByRole('toolbar', { name: '选择高亮颜色' })
    expect(toolbar).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '标记为黄色' }))

    await waitFor(async () => {
      await expect(backend.listHighlights({ repository_id: 1, relative_path: 'notes/real.md' })).resolves.toEqual([
        expect.objectContaining({ color: 'yellow', exact_text: 'duration' }),
      ])
    })
    expect(await screen.findByText('duration')).toHaveClass('cfa-user-highlight-yellow')
    selection.removeAllRanges()
  })

  it('creates the correct highlight from an in-page search match duplicated in nested lists', async () => {
    const backend = createPreviewBackend()
    const exact = '从后向前计算期望并折现'
    const highlightDocument = {
      ...document,
      content: `# Real title\n\n- Two-period binominal model\n  - ${exact}，依次得到中间节点的value\n- Two-period binominal tree(American call)\n  - ${exact}，依次得到中间节点的value（持有至到期的价值）`,
    }
    const { container } = render(
      <Reader backend={backend} document={highlightDocument} loading={false} sidebarOpen onOpenSidebar={vi.fn()} />,
    )

    fireEvent.keyDown(window, { key: 'f', ctrlKey: true })
    const input = await screen.findByLabelText('页内搜索关键词')
    fireEvent.change(input, { target: { value: exact } })
    const match = await waitFor(() => {
      const element = container.querySelector<HTMLElement>('.cfa-find-current')
      expect(element).not.toBeNull()
      return element!
    })
    const text = match.firstChild
    expect(text).not.toBeNull()
    const range = window.document.createRange()
    range.setStart(text!, 0)
    range.setEnd(text!, exact.length)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    fireEvent.mouseUp(match)
    await screen.findByRole('toolbar', { name: '选择高亮颜色' })
    fireEvent.click(screen.getByRole('button', { name: '标记为黄色' }))

    await waitFor(async () => {
      await expect(backend.listHighlights({
        repository_id: 1,
        relative_path: highlightDocument.relative_path,
      })).resolves.toEqual([
        expect.objectContaining({
          exact_text: exact,
          prefix: 'Two-period binominal model',
        }),
      ])
    })
    const items = container.querySelectorAll('.study-prose li li')
    expect(items[0].querySelector('[data-cfa-user-highlight]')).toHaveTextContent(exact)
    expect(items[1].querySelector('[data-cfa-user-highlight]')).not.toBeInTheDocument()
    selection.removeAllRanges()
  })

  it('changes and deletes an existing persisted highlight', async () => {
    const backend = createPreviewBackend()
    const highlightDocument = {
      ...document,
      content: '# Real title\n\nThe duration is important.',
    }
    await backend.createHighlight({
      repository_id: 1,
      relative_path: highlightDocument.relative_path,
      kind: 'text',
      color: 'yellow',
      exact_text: 'duration',
      prefix: 'The ',
      suffix: ' is important.',
      start_offset: 4,
      end_offset: 12,
      source_hash: highlightDocument.content_hash,
    })
    const { container } = render(<Reader backend={backend} document={highlightDocument} loading={false} sidebarOpen onOpenSidebar={vi.fn()} />)

    const mark = await waitFor(() => {
      const element = container.querySelector<HTMLElement>('[data-cfa-user-highlight]')
      expect(element).not.toBeNull()
      return element!
    })
    fireEvent.click(mark)
    await screen.findByRole('toolbar', { name: '修改高亮' })
    fireEvent.click(screen.getByRole('button', { name: '标记为蓝色' }))
    await waitFor(async () => {
      await expect(backend.listHighlights({ repository_id: 1, relative_path: document.relative_path })).resolves.toEqual([
        expect.objectContaining({ color: 'blue' }),
      ])
    })
    expect(container.querySelector('[data-cfa-user-highlight]')).toHaveClass('cfa-user-highlight-blue')

    fireEvent.click(container.querySelector('[data-cfa-user-highlight]')!)
    const toolbar = await screen.findByRole('toolbar', { name: '修改高亮' })
    expect(toolbar).toHaveTextContent('取消高亮')
    fireEvent.click(screen.getByRole('button', { name: '取消高亮' }))
    await waitFor(async () => {
      await expect(backend.listHighlights({ repository_id: 1, relative_path: document.relative_path })).resolves.toEqual([])
    })
    expect(container.querySelector('[data-cfa-user-highlight]')).not.toBeInTheDocument()
  })

  it('keeps the existing-highlight toolbar open after a plain click', async () => {
    const backend = createPreviewBackend()
    const highlightDocument = {
      ...document,
      content: '# Real title\n\nThe duration is important.',
    }
    await backend.createHighlight({
      repository_id: 1,
      relative_path: highlightDocument.relative_path,
      kind: 'text',
      color: 'yellow',
      exact_text: 'duration',
      prefix: 'The ',
      suffix: ' is important.',
      start_offset: 4,
      end_offset: 12,
      source_hash: highlightDocument.content_hash,
    })
    const { container } = render(<Reader backend={backend} document={highlightDocument} loading={false} sidebarOpen onOpenSidebar={vi.fn()} />)

    const mark = await waitFor(() => {
      const element = container.querySelector<HTMLElement>('[data-cfa-user-highlight]')
      expect(element).not.toBeNull()
      return element!
    })
    window.getSelection()?.removeAllRanges()
    fireEvent.mouseUp(mark)
    fireEvent.click(mark)

    const toolbar = await screen.findByRole('toolbar', { name: '修改高亮' })
    await act(async () => {
      await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()))
    })
    expect(toolbar).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '取消高亮' })).toBeVisible()
  })

  it('offers cancellation when selecting text inside an existing highlight', async () => {
    const backend = createPreviewBackend()
    const highlightDocument = {
      ...document,
      content: '# Real title\n\nThe duration is important.',
    }
    await backend.createHighlight({
      repository_id: 1,
      relative_path: highlightDocument.relative_path,
      kind: 'text',
      color: 'yellow',
      exact_text: 'duration',
      prefix: 'The ',
      suffix: ' is important.',
      start_offset: 4,
      end_offset: 12,
      source_hash: highlightDocument.content_hash,
    })
    const { container } = render(<Reader backend={backend} document={highlightDocument} loading={false} sidebarOpen onOpenSidebar={vi.fn()} />)

    const mark = await waitFor(() => {
      const element = container.querySelector<HTMLElement>('[data-cfa-user-highlight]')
      expect(element).not.toBeNull()
      return element!
    })
    const text = mark.firstChild
    expect(text).not.toBeNull()
    const range = window.document.createRange()
    range.setStart(text!, 0)
    range.setEnd(text!, 'duration'.length)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    fireEvent.mouseUp(mark)
    await screen.findByRole('toolbar', { name: '修改高亮' })
    fireEvent.click(screen.getByRole('button', { name: '取消高亮' }))

    await waitFor(async () => {
      await expect(backend.listHighlights({ repository_id: 1, relative_path: document.relative_path })).resolves.toEqual([])
    })
    expect(container.querySelector('[data-cfa-user-highlight]')).not.toBeInTheDocument()
    selection.removeAllRanges()
  })

  it('creates, restores, recolors, and cancels a whole-formula highlight', async () => {
    const backend = createPreviewBackend()
    const formulaDocument = {
      ...document,
      content: '# Real title\n\nBefore $PV$ after.',
    }
    const first = render(
      <Reader backend={backend} document={formulaDocument} loading={false} sidebarOpen onOpenSidebar={vi.fn()} />,
    )
    const formula = await waitFor(() => {
      const element = first.container.querySelector<HTMLElement>('.katex[data-cfa-formula-source="PV"]')
      expect(element).not.toBeNull()
      return element!
    })

    window.getSelection()?.removeAllRanges()
    fireEvent.mouseUp(formula)
    fireEvent.click(formula.querySelector('.katex-html')!)
    const newToolbar = await screen.findByRole('toolbar', { name: '选择高亮颜色' })
    await act(async () => {
      await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()))
    })
    expect(newToolbar).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '标记为黄色' }))

    await waitFor(async () => {
      await expect(backend.listHighlights({
        repository_id: 1,
        relative_path: formulaDocument.relative_path,
      })).resolves.toEqual([
        expect.objectContaining({
          kind: 'formula',
          color: 'yellow',
          exact_text: 'PV',
          prefix: '# Real title\n\nBefore ',
          suffix: ' after.',
          start_offset: 21,
          end_offset: 25,
        }),
      ])
    })
    expect(first.container.querySelector('.katex')).toHaveClass(
      'cfa-user-formula-highlight',
      'cfa-user-highlight-yellow',
    )
    expect(first.container.querySelector('.katex mark')).not.toBeInTheDocument()

    first.unmount()
    const second = render(
      <Reader backend={backend} document={formulaDocument} loading={false} sidebarOpen onOpenSidebar={vi.fn()} />,
    )
    const restored = await waitFor(() => {
      const element = second.container.querySelector<HTMLElement>('[data-cfa-user-highlight="formula"]')
      expect(element).toHaveClass('cfa-user-highlight-yellow')
      return element!
    })
    expect(restored.querySelector('.katex-html')).toBeInTheDocument()
    expect(restored.querySelector('.katex-mathml')).toBeInTheDocument()

    fireEvent.click(restored.querySelector('.katex-html')!)
    await screen.findByRole('toolbar', { name: '修改高亮' })
    fireEvent.click(screen.getByRole('button', { name: '标记为紫色' }))
    await waitFor(() => {
      expect(second.container.querySelector('[data-cfa-user-highlight="formula"]')).toHaveClass(
        'cfa-user-highlight-purple',
      )
    })

    fireEvent.click(second.container.querySelector('[data-cfa-user-highlight="formula"]')!)
    await screen.findByRole('toolbar', { name: '修改高亮' })
    fireEvent.click(screen.getByRole('button', { name: '取消高亮' }))
    await waitFor(async () => {
      await expect(backend.listHighlights({
        repository_id: 1,
        relative_path: formulaDocument.relative_path,
      })).resolves.toEqual([])
    })
    expect(second.container.querySelector('[data-cfa-user-highlight]')).not.toBeInTheDocument()
    expect(second.container.querySelector('.katex-html')).toBeInTheDocument()
  })

  it('uses a minimum of one minute', () => {
    expect(estimateReadingMinutes('short')).toBe(1)
  })

  it('restores the current note position after leaving and returning to the library', async () => {
    const backend = createPreviewBackend()
    const { rerender } = render(<Reader backend={backend} document={document} loading={false} sidebarOpen active onOpenSidebar={vi.fn()} />)
    const reader = screen.getByRole('main', { name: '知识库阅读区' })

    Object.defineProperty(reader, 'scrollTop', { value: 480, writable: true, configurable: true })
    fireEvent.scroll(reader)
    await act(async () => {})

    await act(async () => {
      rerender(<Reader backend={backend} document={document} loading={false} sidebarOpen active={false} onOpenSidebar={vi.fn()} />)
    })
    reader.scrollTop = 0
    await act(async () => {
      rerender(<Reader backend={backend} document={document} loading={false} sidebarOpen active onOpenSidebar={vi.fn()} />)
    })

    expect(reader.scrollTop).toBe(480)
  })

  it('stores independent positions for different notes', async () => {
    const backend = createPreviewBackend()
    const secondDocument = { ...document, relative_path: 'notes/second.md', title: 'Second note', content_hash: 'second' }
    const { rerender } = render(<Reader backend={backend} document={document} loading={false} sidebarOpen active onOpenSidebar={vi.fn()} />)
    const reader = screen.getByRole('main', { name: '知识库阅读区' })

    Object.defineProperty(reader, 'scrollTop', { value: 320, writable: true, configurable: true })
    fireEvent.scroll(reader)
    await act(async () => {})
    await act(async () => {
      rerender(<Reader backend={backend} document={secondDocument} loading={false} sidebarOpen active onOpenSidebar={vi.fn()} />)
    })
    expect(reader.scrollTop).toBe(0)

    reader.scrollTop = 125
    fireEvent.scroll(reader)
    await act(async () => {})
    await act(async () => {
      rerender(<Reader backend={backend} document={document} loading={false} sidebarOpen active onOpenSidebar={vi.fn()} />)
    })
    expect(reader.scrollTop).toBe(320)
  })

  it('scrolls to and flashes the citation heading target', async () => {
    const backend = createPreviewBackend()
    const targetDocument = { ...document, content: '# Real title\n\n## 估值方法\n\nContent about valuation.' }
    render(<Reader backend={backend} document={targetDocument} loading={false} sidebarOpen scrollTarget={{ target: { heading: '估值方法', block_id: null }, seq: 1 }} onOpenSidebar={vi.fn()} />)

    const heading = await screen.findByRole('heading', { name: '估值方法' })
    await waitFor(() => expect(heading).toHaveClass('citation-target-flash'))
  })

  it('scrolls to the visible document title for an H1 citation', async () => {
    const backend = createPreviewBackend()
    render(<Reader backend={backend} document={document} loading={false} sidebarOpen scrollTarget={{ target: { heading: 'Real title', block_id: null }, seq: 1 }} onOpenSidebar={vi.fn()} />)

    const title = await screen.findByRole('heading', { name: 'Real title', level: 1 })
    await waitFor(() => expect(title).toHaveClass('citation-target-flash'))
  })

  it('scrolls to an Obsidian image block ID citation', async () => {
    const backend = createPreviewBackend()
    const targetDocument = { ...document, content: '# Real title\n\n![[chart.png|291]]^8484ea' }
    render(<Reader backend={backend} document={targetDocument} loading={false} sidebarOpen scrollTarget={{ target: { heading: null, block_id: '8484ea' }, seq: 1 }} onOpenSidebar={vi.fn()} />)

    const anchor = await screen.findByLabelText('块锚点 8484ea')
    await waitFor(() => expect(anchor).toHaveClass('citation-target-flash'))
  })

  it('opens in-page search with Ctrl+F and counts matches', async () => {
    const backend = createPreviewBackend()
    render(<Reader backend={backend} document={document} loading={false} sidebarOpen onOpenSidebar={vi.fn()} />)

    fireEvent.keyDown(window, { key: 'f', ctrlKey: true })
    const input = await screen.findByLabelText('页内搜索关键词')
    fireEvent.change(input, { target: { value: 'word' } })
    expect(await screen.findByText(/^1 \/ \d+$/)).toBeInTheDocument()

    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByLabelText('页内搜索关键词')).not.toBeInTheDocument()
  })
})
