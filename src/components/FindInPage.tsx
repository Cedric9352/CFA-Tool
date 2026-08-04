import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, RefObject } from 'react'

interface FindInPageProps {
  rootRef: RefObject<HTMLElement | null>
  contentKey: string
  onClose: () => void
}

function collectMatches(root: HTMLElement, query: string) {
  const normalizedQuery = query.toLocaleLowerCase()
  if (!normalizedQuery) return []

  const ranges: Range[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      if (!parent || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(parent.tagName)) return NodeFilter.FILTER_REJECT
      return node.textContent?.toLocaleLowerCase().includes(normalizedQuery)
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT
    },
  })

  let node: Node | null
  while ((node = walker.nextNode())) {
    const text = node.textContent ?? ''
    const lowerText = text.toLocaleLowerCase()
    let offset = 0
    while (true) {
      const index = lowerText.indexOf(normalizedQuery, offset)
      if (index < 0) break
      const range = document.createRange()
      range.setStart(node, index)
      range.setEnd(node, index + query.length)
      ranges.push(range)
      offset = index + Math.max(query.length, 1)
    }
  }
  return ranges
}

type HighlightApi = {
  CSS?: {
    highlights?: {
      set: (name: string, highlight: unknown) => void
      delete: (name: string) => void
    }
  }
  Highlight?: new (...ranges: Range[]) => unknown
}

function updateHighlights(ranges: Range[], currentIndex: number) {
  const api = window as unknown as HighlightApi
  const highlights = api.CSS?.highlights
  if (!highlights || !api.Highlight) return () => undefined

  const all = new api.Highlight(...ranges)
  const current = ranges[currentIndex] ? new api.Highlight(ranges[currentIndex]) : new api.Highlight()
  highlights.set('cfa-find', all)
  highlights.set('cfa-find-current', current)
  return () => {
    highlights.delete('cfa-find')
    highlights.delete('cfa-find-current')
  }
}

export function FindInPage({ rootRef, contentKey, onClose }: FindInPageProps) {
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<Range[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    const nextMatches = rootRef.current ? collectMatches(rootRef.current, query.trim()) : []
    setMatches(nextMatches)
    setCurrentIndex((index) => nextMatches.length ? Math.min(index, nextMatches.length - 1) : 0)
    return updateHighlights([], 0)
  }, [contentKey, query, rootRef])

  useEffect(() => updateHighlights(matches, currentIndex), [matches, currentIndex])

  useEffect(() => () => {
    for (const range of matches) range.detach?.()
    updateHighlights([], 0)()
  }, [matches])

  const move = (direction: 1 | -1) => {
    if (!matches.length) return
    setCurrentIndex((index) => (index + direction + matches.length) % matches.length)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      move(event.shiftKey ? -1 : 1)
    }
  }

  useEffect(() => {
    const range = matches[currentIndex]
    if (!range) return
    const element = range.startContainer.parentElement
    element?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  }, [currentIndex, matches])

  return (
    <div className="sticky top-12 z-10 border-b border-line bg-panel/95 px-3 py-2 shadow-soft backdrop-blur-md sm:px-5" role="search" aria-label="在笔记中搜索">
      <div className="mx-auto flex max-w-[820px] items-center gap-2">
        <input
          ref={inputRef}
          type="search"
          className="form-control min-w-0 flex-1"
          aria-label="页内搜索关键词"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="搜索当前笔记…"
        />
        <span className="shrink-0 text-xs text-muted" role="status" aria-live="polite">
          {query.trim() ? (matches.length ? `${currentIndex + 1} / ${matches.length}` : '无匹配') : '输入关键词'}
        </span>
        <button type="button" className="icon-button" aria-label="上一个匹配项" title="上一个匹配项" disabled={!matches.length} onClick={() => move(-1)}><ChevronUp size={15} /></button>
        <button type="button" className="icon-button" aria-label="下一个匹配项" title="下一个匹配项" disabled={!matches.length} onClick={() => move(1)}><ChevronDown size={15} /></button>
        <button type="button" className="icon-button" aria-label="关闭页内搜索" title="关闭页内搜索" onClick={onClose}><X size={15} /></button>
      </div>
    </div>
  )
}
