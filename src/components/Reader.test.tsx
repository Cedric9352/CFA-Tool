import { render, screen, waitFor } from '@testing-library/react'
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
})
