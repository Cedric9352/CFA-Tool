import { Clock3, FileText, Menu, Search } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { estimateReadingMinutes } from '../lib/readingTime'
import { errorMessage } from '../lib/tauri'
import type { Backend, DocumentContent, ParsedMarkdown, ScrollTarget } from '../types'
import { ContentRenderer } from './ContentRenderer'
import { FindInPage } from './FindInPage'

interface ReaderProps {
  backend: Backend
  document: DocumentContent | null
  loading: boolean
  sidebarOpen: boolean
  active?: boolean
  scrollTarget?: { target: ScrollTarget; seq: number } | null
  onOpenSidebar: () => void
}

function normalizeHeadingText(value: string): string {
  return value
    .replace(/\s*\^[A-Za-z0-9_-]+\s*$/, '')
    .replace(/[*_`$~[\]()#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase()
}

function findScrollTarget(root: HTMLElement, target: ScrollTarget): Element | null {
  if (target.block_id) {
    const anchor = root.querySelector(`#${CSS.escape(target.block_id)}`)
    if (anchor) return anchor
  }
  if (target.heading) {
    const wanted = normalizeHeadingText(target.heading)
    const headings = [...root.querySelectorAll('[data-reader-title], .study-prose h2, .study-prose h3, .study-prose h4, .study-prose h5, .study-prose h6')]
    const exact = headings.find((heading) => normalizeHeadingText(heading.textContent ?? '') === wanted)
    if (exact) return exact
    if (wanted.length >= 3) {
      return headings.find((heading) => {
        const text = normalizeHeadingText(heading.textContent ?? '')
        return text.length >= 3 && (text.includes(wanted) || wanted.includes(text))
      }) ?? null
    }
  }
  return null
}

export function Reader({ backend, document, loading, sidebarOpen, active = true, scrollTarget, onOpenSidebar }: ReaderProps) {
  const [parsed, setParsed] = useState<ParsedMarkdown | null>(null)
  const [parseError, setParseError] = useState('')
  const [findOpen, setFindOpen] = useState(false)
  const articleRef = useRef<HTMLElement | null>(null)
  const mainRef = useRef<HTMLElement | null>(null)
  const handledScrollRef = useRef(0)
  const scrollPositionsRef = useRef(new Map<string, number>())
  const documentKey = document ? `${document.repository_id}:${document.relative_path}` : null
  const readingMinutes = document ? estimateReadingMinutes(document.content) : 0

  useLayoutEffect(() => {
    const main = mainRef.current
    if (!active || !main || !documentKey) return

    const savedPosition = scrollPositionsRef.current.get(documentKey)
    main.scrollTop = savedPosition ?? 0
  }, [active, documentKey])

  useEffect(() => {
    let active = true
    setParsed(null)
    setParseError('')
    setFindOpen(false)
    if (!document) return () => { active = false }
    void backend.parseMarkdown({ markdown: document.content })
      .then((result) => { if (active) setParsed(result) })
      .catch((error) => { if (active) setParseError(errorMessage(error)) })
    return () => { active = false }
  }, [backend, document])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f' && document && active) {
        event.preventDefault()
        setFindOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, document])

  useEffect(() => {
    if (!scrollTarget || !document) return
    if (handledScrollRef.current >= scrollTarget.seq) return
    if (scrollTarget.target.block_id && !parsed) return
    const frame = requestAnimationFrame(() => {
      const root = articleRef.current
      if (!root) return
      const element = findScrollTarget(root, scrollTarget.target)
      handledScrollRef.current = scrollTarget.seq
      if (!element) return
      const reduced = window.document.documentElement.classList.contains('reduce-motion')
      element.scrollIntoView?.({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
      element.classList.add('citation-target-flash')
      window.setTimeout(() => element.classList.remove('citation-target-flash'), 1800)
    })
    return () => cancelAnimationFrame(frame)
  }, [scrollTarget, document, parsed])

  return (
    <main
      ref={mainRef}
      className={`${active ? 'block' : 'hidden'} min-w-0 flex-1 overflow-y-auto bg-canvas`}
      id={active ? 'main-content' : undefined}
      aria-label="知识库阅读区"
      onScroll={(event) => {
        if (documentKey) scrollPositionsRef.current.set(documentKey, event.currentTarget.scrollTop)
      }}
    >
      <div className="sticky top-0 z-20 flex h-12 items-center justify-between border-b border-line bg-canvas/95 px-3 backdrop-blur-md sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          {!sidebarOpen && <button type="button" className="icon-button" onClick={onOpenSidebar} aria-label="打开知识库侧栏"><Menu size={16} /></button>}
          <p className="truncate text-xs text-muted" title={document?.relative_path}>{document?.relative_path ?? '尚未打开笔记'}</p>
        </div>
        {document && <button type="button" className="icon-button shrink-0" aria-label="在笔记中搜索（Ctrl/Cmd+F）" title="在笔记中搜索（Ctrl/Cmd+F）" onClick={() => setFindOpen((value) => !value)}><Search size={15} /></button>}
      </div>

      {findOpen && document && <FindInPage rootRef={articleRef} contentKey={`${document.content_hash}:${parsed ? 'parsed' : 'raw'}`} onClose={() => setFindOpen(false)} />}

      {loading ? (
        <div className="grid min-h-[60vh] place-items-center px-6" role="status"><p className="text-sm text-muted">正在读取文档…</p></div>
      ) : document ? (
        <article ref={articleRef} className="mx-auto w-full max-w-[820px] px-6 pb-24 pt-12 sm:px-10 lg:px-14">
          <header className="mb-8 pb-2">
            <p className="eyebrow">Indexed markdown</p>
            <h1 data-reader-title className="mt-3 scroll-mt-16 font-serif text-3xl font-semibold tracking-tight text-ink sm:text-[42px] sm:leading-tight">{document.title}</h1>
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
