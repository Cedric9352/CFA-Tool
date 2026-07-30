import { Clock3, FileText, Menu } from 'lucide-react'
import { useEffect, useState } from 'react'
import { estimateReadingMinutes } from '../lib/readingTime'
import { errorMessage } from '../lib/tauri'
import type { Backend, DocumentContent, ParsedMarkdown } from '../types'
import { ContentRenderer } from './ContentRenderer'

interface ReaderProps {
  backend: Backend
  document: DocumentContent | null
  loading: boolean
  sidebarOpen: boolean
  onOpenSidebar: () => void
}

export function Reader({ backend, document, loading, sidebarOpen, onOpenSidebar }: ReaderProps) {
  const [parsed, setParsed] = useState<ParsedMarkdown | null>(null)
  const [parseError, setParseError] = useState('')
  const readingMinutes = document ? estimateReadingMinutes(document.content) : 0

  useEffect(() => {
    let active = true
    setParsed(null)
    setParseError('')
    if (!document) return () => { active = false }
    void backend.parseMarkdown({ markdown: document.content })
      .then((result) => { if (active) setParsed(result) })
      .catch((error) => { if (active) setParseError(errorMessage(error)) })
    return () => { active = false }
  }, [backend, document])

  return (
    <main className="min-w-0 flex-1 overflow-y-auto bg-canvas" id="main-content">
      <div className="sticky top-0 z-20 flex h-12 items-center justify-between border-b border-line bg-canvas/95 px-3 backdrop-blur-md sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          {!sidebarOpen && <button type="button" className="icon-button" onClick={onOpenSidebar} aria-label="打开知识库侧栏"><Menu size={16} /></button>}
          <p className="truncate text-xs text-muted" title={document?.relative_path}>{document?.relative_path ?? '尚未打开笔记'}</p>
        </div>
      </div>

      {loading ? (
        <div className="grid min-h-[60vh] place-items-center px-6" role="status"><p className="text-sm text-muted">正在读取文档…</p></div>
      ) : document ? (
        <article className="mx-auto w-full max-w-[820px] px-6 pb-24 pt-12 sm:px-10 lg:px-14">
          <header className="mb-8 pb-2">
            <p className="eyebrow">Indexed markdown</p>
            <h1 className="mt-3 font-serif text-3xl font-semibold tracking-tight text-ink sm:text-[42px] sm:leading-tight">{document.title}</h1>
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1.5"><Clock3 size={13} />约 {readingMinutes} 分钟阅读</span>
              <span className="break-all font-mono">{document.relative_path}</span>
            </div>
          </header>
          <ContentRenderer backend={backend} repositoryId={document.repository_id} documentPath={document.relative_path} content={document.content} parsed={parsed} />
          {parseError && <p className="mt-6 rounded-lg border border-danger/25 bg-danger/5 p-3 text-xs text-danger" role="alert">Markdown 解析失败：{parseError}</p>}
          {!!parsed?.diagnostics.length && <section className="mt-6 rounded-lg border border-gold/25 bg-gold/5 p-3 text-xs text-body" aria-label="Markdown 解析诊断"><p className="font-semibold text-ink">Markdown 解析诊断</p><ul className="mt-2 space-y-1 font-mono text-[10px] text-muted">{parsed.diagnostics.map((item, index) => <li key={`${item.offset}:${index}`}>字节 {item.offset}：{item.message}</li>)}</ul></section>}
        </article>
      ) : (
        <div className="grid min-h-[65vh] place-items-center px-6">
          <div className="max-w-sm text-center">
            <div className="mx-auto grid size-12 place-items-center rounded-2xl border border-line bg-panel text-gold shadow-soft"><FileText size={20} /></div>
            <h1 className="mt-5 font-serif text-2xl font-semibold text-ink">选择一篇 Markdown 笔记</h1>
            <p className="mt-2 text-sm leading-6 text-muted">先在左侧选择仓库并建立索引，然后搜索标题或正文。</p>
          </div>
        </div>
      )}
    </main>
  )
}
