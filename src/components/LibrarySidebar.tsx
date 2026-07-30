import { DatabaseZap, FolderGit2, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { errorMessage } from '../lib/tauri'
import type { Backend, DocumentContent, DocumentSummary, GitSyncOutcome, ReadDocumentInput, Repository, SearchHit } from '../types'
import { DocumentTree } from './DocumentTree'

interface LibrarySidebarProps {
  backend: Backend
  repositories: Repository[]
  defaultNotesPath: string
  activeDocument: DocumentContent | null
  onRepositoriesChange: (repositories: Repository[]) => void
  onOpenDocument: (input: ReadDocumentInput) => void
  onClose: () => void
}

export function LibrarySidebar({ backend, repositories, defaultNotesPath, activeDocument, onRepositoriesChange, onOpenDocument, onClose }: LibrarySidebarProps) {
  const [repositoryId, setRepositoryId] = useState<number | null>(repositories[0]?.id ?? null)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [documents, setDocuments] = useState<DocumentSummary[]>([])
  const [documentsLoading, setDocumentsLoading] = useState(false)
  const [syncOutcome, setSyncOutcome] = useState<GitSyncOutcome | null>(null)
  const [syncState, setSyncState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [syncError, setSyncError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [name, setName] = useState('CFA Notes')
  const [path, setPath] = useState(defaultNotesPath)
  const [confirmRemove, setConfirmRemove] = useState(false)

  useEffect(() => {
    if (repositoryId === null || repositories.some((repository) => repository.id === repositoryId)) return
    setRepositoryId(repositories[0]?.id ?? null)
  }, [repositories, repositoryId])

  useEffect(() => {
    setPath((current) => current || defaultNotesPath)
  }, [defaultNotesPath])

  useEffect(() => {
    let active = true
    setDocuments([])
    if (repositoryId === null) return () => { active = false }
    setDocumentsLoading(true)
    void backend.listDocuments({ repository_id: repositoryId })
      .then((items) => { if (active) setDocuments(items) })
      .catch((error) => { if (active) setMessage(errorMessage(error)) })
      .finally(() => { if (active) setDocumentsLoading(false) })
    return () => { active = false }
  }, [backend, repositoryId])

  const refreshRepositories = async () => onRepositoriesChange(await backend.listRepositories())
  const refreshDocuments = async (id = repositoryId) => {
    if (id === null) return
    setDocuments(await backend.listDocuments({ repository_id: id }))
  }

  const runSearch = async (value = query) => {
    const normalized = value.trim()
    if (!normalized) {
      setHits([])
      setMessage('')
      return
    }
    setBusy('search')
    setMessage('')
    try {
      setHits(await backend.searchDocuments({ repository_id: repositoryId, query: normalized, limit: 50 }))
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setBusy(null)
    }
  }

  const addRepository = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!name.trim() || !path.trim()) return
    setBusy('add')
    setMessage('')
    try {
      const added = await backend.addRepository({ name: name.trim(), path: path.trim() })
      await refreshRepositories()
      setRepositoryId(added.id)
      setShowAdd(false)
      setMessage('仓库已添加，请建立索引。')
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setBusy(null)
    }
  }

  const removeRepository = async () => {
    if (repositoryId === null) return
    setBusy('remove')
    try {
      await backend.removeRepository({ repository_id: repositoryId })
      setHits([])
      setConfirmRemove(false)
      await refreshRepositories()
      setMessage('仓库已移除，磁盘文件未删除。')
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setBusy(null)
    }
  }

  const indexRepository = async () => {
    if (repositoryId === null) return
    setBusy('index')
    setMessage('')
    try {
      const report = await backend.indexRepository({ repository_id: repositoryId })
      await refreshDocuments(repositoryId)
      setMessage(`索引完成：扫描 ${report.scanned}，新增 ${report.added}，更新 ${report.updated}。`)
      if (query.trim()) await runSearch()
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setBusy(null)
    }
  }

  const syncRepository = async () => {
    if (repositoryId === null) return
    setBusy('sync')
    setMessage('')
    setSyncOutcome(null)
    setSyncError('')
    setSyncState('loading')
    try {
      const outcome = await backend.gitSync({ repository_id: repositoryId, remote: null, branch: null, fast_forward: true })
      if (outcome.status === 'fast_forwarded') {
        await backend.indexRepository({ repository_id: repositoryId })
        await refreshDocuments(repositoryId)
        if (query.trim()) await runSearch()
      }
      setSyncOutcome(outcome)
      setSyncState(outcome.status === 'error' ? 'error' : 'ready')
      if (outcome.status === 'error') setSyncError(outcome.detail)
    } catch (error) {
      setSyncError(errorMessage(error))
      setSyncState('error')
    } finally {
      setBusy(null)
    }
  }

  const syncLabel = (() => {
    if (syncState === 'loading') return '正在同步 Git…'
    if (syncState === 'error') return `同步失败：${syncError}`
    if (!syncOutcome) return '仅在点击同步时检查远程更新'
    switch (syncOutcome.status) {
      case 'up_to_date': return '已是最新'
      case 'fast_forwarded': return `已更新 ${syncOutcome.behind} 个提交并重建索引`
      case 'has_updates': return `远程有 ${syncOutcome.behind} 个新提交`
      case 'dirty': return '工作区有未提交修改，已跳过'
      case 'diverged': return '分支已分叉，请手动处理'
      case 'ahead': return `本地领先远程 ${syncOutcome.ahead} 个提交`
      case 'error': return `同步失败：${syncOutcome.detail}`
    }
  })()

  const selectedRepository = repositories.find((repository) => repository.id === repositoryId)
  const displayRepositoryPath = selectedRepository?.path.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/, '')

  return (
    <aside className="flex min-h-0 w-[310px] shrink-0 flex-col border-r border-line bg-sidebar max-lg:absolute max-lg:inset-y-0 max-lg:left-0 max-lg:z-30 max-lg:shadow-2xl" aria-label="知识库侧栏">
      <div className="flex h-12 items-center justify-between border-b border-line px-3">
        <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Repositories</span>
        <div className="flex items-center gap-1">
          <button type="button" className="icon-button" onClick={() => setShowAdd((value) => !value)} aria-label="添加仓库"><Plus size={15} /></button>
          <button type="button" className="icon-button" onClick={onClose} aria-label="收起知识库侧栏"><X size={15} /></button>
        </div>
      </div>

      {showAdd && (
        <form className="space-y-2 border-b border-line bg-panel p-3" onSubmit={addRepository}>
          <label className="block text-[11px] font-semibold text-ink" htmlFor="repository-name">名称</label>
          <input id="repository-name" className="form-control w-full" value={name} onChange={(event) => setName(event.target.value)} required />
          <label className="block text-[11px] font-semibold text-ink" htmlFor="repository-path">本地路径</label>
          <input id="repository-path" className="form-control w-full" value={path} onChange={(event) => setPath(event.target.value)} placeholder="输入 notes 仓库的绝对路径" required />
          <button className="primary-button w-full" disabled={busy === 'add'}>添加本地仓库</button>
        </form>
      )}

      <div className="border-b border-line p-3">
        {repositories.length ? (
          <>
            <label className="sr-only" htmlFor="repository-select">当前仓库</label>
            <select id="repository-select" className="form-control w-full" value={repositoryId ?? ''} onChange={(event) => { setRepositoryId(Number(event.target.value)); setHits([]); setConfirmRemove(false) }}>
              {repositories.map((repository) => <option key={repository.id} value={repository.id}>{repository.name}</option>)}
            </select>
            <p className="mt-2 truncate text-[10px] text-muted" title={displayRepositoryPath}>{displayRepositoryPath}</p>
            <div className="mt-3 grid grid-cols-3 gap-1.5">
              <button type="button" className="secondary-button px-2" onClick={indexRepository} disabled={busy !== null}><DatabaseZap size={13} />索引</button>
              <button type="button" className="secondary-button px-2" onClick={syncRepository} disabled={busy !== null} title="fetch 后仅执行 fast-forward 更新，不处理冲突"><RefreshCw size={13} />同步</button>
              <button type="button" className="secondary-button px-2 text-danger" onClick={() => setConfirmRemove(true)} disabled={busy !== null}><Trash2 size={13} />移除</button>
            </div>
            {confirmRemove && <div className="mt-2 rounded-lg border border-danger/25 bg-danger/5 p-2 text-[11px]"><p className="text-body">仅移除应用记录，不删除磁盘文件。</p><div className="mt-2 flex gap-2"><button type="button" className="primary-button min-h-8 flex-1 bg-danger" onClick={removeRepository}>确认移除</button><button type="button" className="secondary-button min-h-8" onClick={() => setConfirmRemove(false)}>取消</button></div></div>}
            <div className="mt-3 rounded-lg border border-line bg-panel/70 p-2" aria-live="polite" aria-busy={syncState === 'loading'}>
              <p className={`flex items-center gap-1.5 text-[10px] ${syncState === 'error' ? 'text-danger' : 'text-muted'}`}>
                <FolderGit2 size={12} />
                {syncLabel}
              </p>
            </div>
          </>
        ) : <p className="sidebar-empty">还没有仓库。点击上方加号添加本地笔记目录。</p>}
      </div>

      <form className="p-3 pb-2" onSubmit={(event) => { event.preventDefault(); void runSearch() }} role="search">
        <div className="search-field">
          <Search size={14} aria-hidden="true" />
          <label className="sr-only" htmlFor="document-search">搜索已索引笔记</label>
          <input id="document-search" aria-label="搜索已索引笔记" type="search" value={query} onChange={(event) => { setQuery(event.target.value); if (!event.target.value.trim()) setHits([]) }} placeholder="搜索标题或正文…" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted/70" disabled={!repositories.length} />
          <button type="submit" className="text-[10px] font-semibold text-gold" disabled={!query.trim() || busy === 'search'}>搜索</button>
        </div>
      </form>

      {message && <p className="mx-3 mb-2 rounded-lg border border-line bg-panel p-2 text-[11px] leading-5 text-muted" role="status">{message}</p>}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {!query.trim() ? (!repositories.length ? <p className="sidebar-empty">添加仓库后，这里会显示笔记目录。</p> : documentsLoading ? <p className="sidebar-empty" role="status">正在读取目录…</p> : <DocumentTree documents={documents} activeDocument={activeDocument} onOpenDocument={onOpenDocument} />) : busy === 'search' ? <p className="sidebar-empty" role="status">正在搜索…</p> : hits.length ? (
          <ul className="space-y-1" aria-label="搜索结果">
            {hits.map((hit) => {
              const active = activeDocument?.repository_id === hit.repository_id && activeDocument.relative_path === hit.relative_path
              const location = `${hit.heading ? `#${hit.heading}` : ''}${hit.block_id ? `^${hit.block_id}` : ''}`
              return <li key={`${hit.repository_id}:${hit.relative_path}:${hit.heading ?? ''}:${hit.block_id ?? ''}`}><button type="button" className={`w-full rounded-lg border p-3 text-left transition ${active ? 'border-gold bg-panel' : 'border-transparent hover:border-line hover:bg-panel/70'}`} onClick={() => onOpenDocument({ repository_id: hit.repository_id, relative_path: hit.relative_path })}><span className="block truncate text-xs font-semibold text-ink">{hit.title}</span><span className="mt-1 block truncate font-mono text-[9px] text-muted">{hit.relative_path}{location}</span><span className="mt-2 line-clamp-2 block text-[11px] leading-5 text-body">{hit.excerpt}</span></button></li>
            })}
          </ul>
        ) : <p className="sidebar-empty">没有搜索结果。确认仓库已建立索引。</p>}
      </div>
    </aside>
  )
}
