import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createPreviewBackend } from '../preview/backend'
import { LibrarySidebar } from './LibrarySidebar'

const repository = { id: 1, name: 'Notes', path: 'D:/notes', created_at: 1, updated_at: 1 }

function renderSidebar(backend = createPreviewBackend(), overrides: Partial<React.ComponentProps<typeof LibrarySidebar>> = {}) {
  const props: React.ComponentProps<typeof LibrarySidebar> = { backend, repositories: [repository], defaultNotesPath: 'D:/notes', activeDocument: null, onRepositoriesChange: vi.fn(), onOpenDocument: vi.fn(), onClose: vi.fn(), ...overrides }
  return { props, ...render(<LibrarySidebar {...props} />) }
}

describe('LibrarySidebar manual synchronization and directory browsing', () => {
  it('loads the local document tree without running git commands', async () => {
    const backend = createPreviewBackend()
    const status = vi.spyOn(backend, 'gitStatus')
    const sync = vi.spyOn(backend, 'gitSync')
    const listDocuments = vi.spyOn(backend, 'listDocuments')

    renderSidebar(backend)

    expect(status).not.toHaveBeenCalled()
    expect(sync).not.toHaveBeenCalled()
    expect(screen.getByText('仅在点击同步时以远程分支内容为准')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /CFA L2/ })).toBeInTheDocument()
    expect(listDocuments).toHaveBeenCalledWith({ repository_id: 1 })
  })

  it('opens indexed documents from a collapsible parent directory', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    const onOpenDocument = vi.fn()
    renderSidebar(backend, { onOpenDocument })

    const folder = await screen.findByRole('button', { name: /CFA L2/ })
    expect(screen.getByRole('button', { name: '权益' })).toBeInTheDocument()
    await user.click(folder)
    expect(screen.queryByRole('button', { name: '权益' })).not.toBeInTheDocument()
    await user.click(folder)
    await user.click(screen.getByRole('button', { name: '权益' }))
    expect(onOpenDocument).toHaveBeenCalledWith({ repository_id: 1, relative_path: 'CFA L2/Equity Investments.md' })
  })

  it('cleans the Windows verbatim prefix in the visible repository path', async () => {
    renderSidebar(createPreviewBackend(), { repositories: [{ ...repository, path: '\\\\?\\D:\\work\\cfa-notes' }] })
    expect(screen.getByText('D:\\work\\cfa-notes')).toBeInTheDocument()
    expect(screen.queryByText(/\\\\\?\\/)).not.toBeInTheDocument()
    await screen.findByRole('navigation', { name: '已索引笔记目录' })
  })

  it('shows the up-to-date result without rebuilding the index', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    backend.gitSync = vi.fn().mockResolvedValue({ status: 'up_to_date', ahead: 0, behind: 0, detail: 'already up to date' })
    const index = vi.spyOn(backend, 'indexRepository')
    renderSidebar(backend)

    await user.click(screen.getByRole('button', { name: '同步' }))

    expect(await screen.findByText('已是最新')).toBeInTheDocument()
    expect(index).not.toHaveBeenCalled()
  })

  it('rebuilds the index and refreshes the tree after mirroring the remote', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    const index = vi.spyOn(backend, 'indexRepository')
    const listDocuments = vi.spyOn(backend, 'listDocuments')
    renderSidebar(backend)
    await screen.findByRole('navigation', { name: '已索引笔记目录' })
    listDocuments.mockClear()

    await user.click(screen.getByRole('button', { name: '同步' }))

    expect(await screen.findByText('已同步远程内容并重建索引')).toBeInTheDocument()
    await waitFor(() => expect(index).toHaveBeenCalledWith({ repository_id: 1 }))
    expect(listDocuments).toHaveBeenCalledWith({ repository_id: 1 })
  })

  it('refuses to mirror a repository with local changes', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    backend.gitSync = vi.fn().mockResolvedValue({ status: 'dirty', ahead: 0, behind: 0, detail: 'working tree has local changes' })
    const index = vi.spyOn(backend, 'indexRepository')
    renderSidebar(backend)

    await user.click(screen.getByRole('button', { name: '同步' }))

    expect(await screen.findByText('检测到本地修改，未执行同步')).toBeInTheDocument()
    expect(index).not.toHaveBeenCalled()
  })

  it('announces synchronization failures', async () => {
    const user = userEvent.setup()
    const backend = createPreviewBackend()
    backend.gitSync = vi.fn().mockRejectedValue(new Error('not a git repository'))
    renderSidebar(backend)

    await user.click(screen.getByRole('button', { name: '同步' }))

    expect(await screen.findByText('同步失败：not a git repository')).toBeInTheDocument()
  })
})
