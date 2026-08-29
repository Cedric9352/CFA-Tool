import { Clock3, FileText, Menu, Search, Trash2, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { estimateReadingMinutes } from '../lib/readingTime'
import { errorMessage } from '../lib/tauri'
import {
  getUserFormulaHighlightSelection,
  getUserHighlightSelection,
  removeUserHighlightWrappers,
  type UserHighlightSelection,
} from '../lib/userHighlights'
import type { Backend, DocumentContent, HighlightColor, ParsedMarkdown, ScrollTarget, UserHighlight } from '../types'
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

const highlightColors: Array<{ value: HighlightColor; label: string }> = [
  { value: 'yellow', label: '黄色' },
  { value: 'green', label: '绿色' },
  { value: 'blue', label: '蓝色' },
  { value: 'pink', label: '粉色' },
  { value: 'purple', label: '紫色' },
  { value: 'orange', label: '橙色' },
]

type HighlightMenu =
  | { kind: 'new'; selection: UserHighlightSelection }
  | { kind: 'existing'; highlight: UserHighlight; rect: DOMRect }

function toolbarPosition(rect: DOMRect, kind: HighlightMenu['kind']): CSSProperties {
  const requestedWidth = kind === 'existing' ? 340 : 260
  const width = Math.min(requestedWidth, Math.max(window.innerWidth - 16, 0))
  const left = Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8))
  const top = rect.top >= 58 ? rect.top - 52 : rect.bottom + 8
  return { left, top: Math.max(8, top) }
}

function highlightElementForNode(root: HTMLElement, node: Node): HTMLElement | null {
  const element = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement
  const highlight = element?.closest<HTMLElement>('[data-cfa-user-highlight]')
  return highlight && root.contains(highlight) ? highlight : null
}

function formulaElementForNode(root: HTMLElement, node: Node): HTMLElement | null {
  const element = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement
  const formula = element?.closest<HTMLElement>('.katex[data-cfa-formula-source]')
  return formula && root.contains(formula) ? formula : null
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
  const [userHighlights, setUserHighlights] = useState<UserHighlight[]>([])
  const [highlightMenu, setHighlightMenu] = useState<HighlightMenu | null>(null)
  const [highlightError, setHighlightError] = useState('')
  const [highlightSaving, setHighlightSaving] = useState(false)
  const articleRef = useRef<HTMLElement | null>(null)
  const proseRef = useRef<HTMLDivElement | null>(null)
  const mainRef = useRef<HTMLElement | null>(null)
  const handledScrollRef = useRef(0)
  const scrollPositionsRef = useRef(new Map<string, number>())
  const documentKey = document ? `${document.repository_id}:${document.relative_path}` : null
  const documentContent = document?.content
  const readingMinutes = useMemo(
    () => documentContent ? estimateReadingMinutes(documentContent) : 0,
    [documentContent],
  )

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
    let active = true
    setUserHighlights([])
    setHighlightMenu(null)
    setHighlightError('')
    if (!document) return () => { active = false }
    void backend.listHighlights({ repository_id: document.repository_id, relative_path: document.relative_path })
      .then((result) => { if (active) setUserHighlights(result) })
      .catch((error) => { if (active) setHighlightError(errorMessage(error)) })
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

  const closeHighlightMenu = () => {
    setHighlightMenu(null)
    window.getSelection()?.removeAllRanges()
  }

  const captureHighlightSelection = () => {
    const root = proseRef.current
    if (!root || !document) return
    const selection = window.getSelection()
    if (selection && selection.rangeCount > 0 && !selection.isCollapsed) {
      const range = selection.getRangeAt(0)
      const startHighlight = highlightElementForNode(root, range.startContainer)
      const endHighlight = highlightElementForNode(root, range.endContainer)
      const startId = Number(startHighlight?.dataset.userHighlightId)
      const endId = Number(endHighlight?.dataset.userHighlightId)
      if (startHighlight && endHighlight && Number.isFinite(startId) && startId === endId) {
        const highlight = userHighlights.find((item) => item.id === startId)
        if (highlight) {
          const rect = typeof range.getBoundingClientRect === 'function'
            ? range.getBoundingClientRect()
            : startHighlight.getBoundingClientRect()
          setFindOpen(false)
          setHighlightError('')
          setHighlightMenu({ kind: 'existing', highlight, rect })
          return
        }
      }

      const startFormula = formulaElementForNode(root, range.startContainer)
      const endFormula = formulaElementForNode(root, range.endContainer)
      if (startFormula && startFormula === endFormula) {
        const formulaSelection = getUserFormulaHighlightSelection(root, startFormula)
        if (formulaSelection) {
          setFindOpen(false)
          setHighlightError('')
          setHighlightMenu({ kind: 'new', selection: formulaSelection })
          return
        }
      }
    }

    const next = getUserHighlightSelection(root)
    if (!next) {
      if (!selection?.toString()) setHighlightMenu(null)
      return
    }
    setFindOpen(false)
    setHighlightError('')
    setHighlightMenu({ kind: 'new', selection: next })
  }

  const saveHighlightColor = async (color: HighlightColor) => {
    if (!highlightMenu || !document) return
    setHighlightSaving(true)
    setHighlightError('')
    try {
      if (highlightMenu.kind === 'new') {
        const created = await backend.createHighlight({
          repository_id: document.repository_id,
          relative_path: document.relative_path,
          kind: highlightMenu.selection.kind,
          color,
          exact_text: highlightMenu.selection.exact_text,
          prefix: highlightMenu.selection.prefix,
          suffix: highlightMenu.selection.suffix,
          start_offset: highlightMenu.selection.start_offset,
          end_offset: highlightMenu.selection.end_offset,
          source_hash: document.content_hash,
        })
        // React must reconcile a clean Markdown tree; user wrappers are
        // imperative DOM nodes and would otherwise cause a visible repaint.
        if (proseRef.current) removeUserHighlightWrappers(proseRef.current)
        setUserHighlights((current) => [...current, created])
      } else {
        const updated = await backend.updateHighlightColor({
          repository_id: document.repository_id,
          highlight_id: highlightMenu.highlight.id,
          color,
        })
        if (proseRef.current) removeUserHighlightWrappers(proseRef.current)
        setUserHighlights((current) => current.map((item) => item.id === updated.id ? updated : item))
      }
      closeHighlightMenu()
    } catch (error) {
      setHighlightError(errorMessage(error))
    } finally {
      setHighlightSaving(false)
    }
  }

  const deleteSelectedHighlight = async () => {
    if (!highlightMenu || highlightMenu.kind !== 'existing' || !document) return
    setHighlightSaving(true)
    setHighlightError('')
    try {
      await backend.deleteHighlight({ repository_id: document.repository_id, highlight_id: highlightMenu.highlight.id })
      if (proseRef.current) removeUserHighlightWrappers(proseRef.current)
      setUserHighlights((current) => current.filter((item) => item.id !== highlightMenu.highlight.id))
      closeHighlightMenu()
    } catch (error) {
      setHighlightError(errorMessage(error))
    } finally {
      setHighlightSaving(false)
    }
  }

  const selectExistingHighlight = (highlight: UserHighlight, rect: DOMRect) => {
    setHighlightError('')
    setHighlightMenu({ kind: 'existing', highlight, rect })
  }

  const selectFormulaHighlight = (selection: UserHighlightSelection) => {
    setFindOpen(false)
    setHighlightError('')
    setHighlightMenu({ kind: 'new', selection })
  }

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

      {highlightMenu && (
        <div
          className="user-highlight-toolbar"
          style={toolbarPosition(highlightMenu.kind === 'new' ? highlightMenu.selection.rect : highlightMenu.rect, highlightMenu.kind)}
          role="toolbar"
          aria-label={highlightMenu.kind === 'new' ? '选择高亮颜色' : '修改高亮'}
          onPointerDown={(event) => event.preventDefault()}
        >
          <span className="user-highlight-toolbar-label">{highlightMenu.kind === 'new' ? '标记为' : '高亮颜色'}</span>
          <div className="user-highlight-color-list">
            {highlightColors.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                className={`user-highlight-color user-highlight-color-${value}`}
                aria-label={`标记为${label}`}
                title={label}
                disabled={highlightSaving}
                onClick={() => void saveHighlightColor(value)}
              />
            ))}
          </div>
          {highlightMenu.kind === 'existing' && (
            <button type="button" className="user-highlight-remove" aria-label="取消高亮" title="取消高亮并保留原文" disabled={highlightSaving} onClick={() => void deleteSelectedHighlight()}><Trash2 size={13} /><span>取消高亮</span></button>
          )}
          <button type="button" className="icon-button" aria-label="取消高亮操作" title="取消" disabled={highlightSaving} onClick={closeHighlightMenu}><X size={14} /></button>
          {highlightError && <span className="user-highlight-error" role="alert">{highlightError}</span>}
        </div>
      )}

      {loading ? (
        <div className="grid min-h-[60vh] place-items-center px-6" role="status"><p className="text-sm text-muted">正在读取文档…</p></div>
      ) : document ? (
        <article
          ref={articleRef}
          className="mx-auto w-full max-w-[820px] px-6 pb-24 pt-12 sm:px-10 lg:px-14"
          onMouseUp={(event) => {
            const target = (event.target as HTMLElement).closest?.(
              '[data-cfa-user-highlight], .katex[data-cfa-formula-source]',
            )
            const selection = window.getSelection()
            // Plain clicks on existing marks and whole formulas are handled by
            // ContentRenderer's click delegation. Queuing selection capture here
            // would run after that click and immediately close the toolbar.
            if (target && (!selection || selection.isCollapsed)) return
            window.requestAnimationFrame(captureHighlightSelection)
          }}
        >
          <header className="mb-8 pb-2">
            <p className="eyebrow">Indexed markdown</p>
            <h1 data-reader-title className="mt-3 scroll-mt-16 font-serif text-3xl font-semibold tracking-tight text-ink sm:text-[42px] sm:leading-tight">{document.title}</h1>
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1.5"><Clock3 size={13} />约 {readingMinutes} 分钟阅读</span>
              <span className="break-all font-mono">{document.relative_path}</span>
            </div>
          </header>
          <ContentRenderer
            backend={backend}
            repositoryId={document.repository_id}
            documentPath={document.relative_path}
            content={document.content}
            parsed={parsed}
            containerRef={proseRef}
            userHighlights={userHighlights}
            onUserHighlightClick={selectExistingHighlight}
            onUserFormulaClick={selectFormulaHighlight}
          />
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
