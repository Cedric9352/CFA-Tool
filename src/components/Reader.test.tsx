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
