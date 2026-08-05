import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, RefObject } from 'react'

interface FindInPageProps {
  rootRef: RefObject<HTMLElement | null>
  contentKey: string
  onClose: () => void
}

interface TextMatch {
  node: Text
  start: number
  end: number
}

const MATCH_ATTRIBUTE = 'data-cfa-find-match'
const MATCH_SELECTOR = `[${MATCH_ATTRIBUTE}]`

function isHiddenText(element: Element | null): boolean {
  if (!element) return true
  if (element.closest(`.sr-only, .katex-mathml, ${MATCH_SELECTOR}`)) return true
  const ariaHidden = element.closest('[aria-hidden="true"]')
  if (ariaHidden && !ariaHidden.closest('.katex-html')) return true
  const style = window.getComputedStyle(element)
  if (style.display === 'none' || style.visibility === 'hidden') return true
  return style.opacity !== '' && Number(style.opacity) === 0
}

function collectMatches(root: HTMLElement, query: string): TextMatch[] {
  const normalizedQuery = query.toLocaleLowerCase()
  if (!normalizedQuery) return []

  const matches: TextMatch[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      if (!parent || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(parent.tagName) || isHiddenText(parent)) {
        return NodeFilter.FILTER_REJECT
      }
      return node.textContent?.toLocaleLowerCase().includes(normalizedQuery)
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT
    },
  })

  let node: Node | null
  while ((node = walker.nextNode())) {
    const textNode = node as Text
    const text = textNode.data
    const lowerText = text.toLocaleLowerCase()
    let offset = 0
    while (true) {
      const index = lowerText.indexOf(normalizedQuery, offset)
      if (index < 0) break
      matches.push({ node: textNode, start: index, end: Math.min(index + query.length, text.length) })
      offset = index + Math.max(query.length, 1)
    }
  }
  return matches
}

function wrapMatches(root: HTMLElement, query: string): HTMLElement[] {
  const textMatches = collectMatches(root, query)
  const elements: Array<HTMLElement | undefined> = new Array(textMatches.length)

  // Work backwards so earlier offsets in the same text node remain valid after
  // a later match has been wrapped.
  for (let index = textMatches.length - 1; index >= 0; index -= 1) {
    const match = textMatches[index]
    if (!match.node.isConnected || !root.contains(match.node)) continue
    const range = document.createRange()
    range.setStart(match.node, match.start)
    range.setEnd(match.node, match.end)
    const element = document.createElement('span')
    element.className = 'cfa-find-match'
    element.setAttribute(MATCH_ATTRIBUTE, '')
    range.surroundContents(element)
    elements[index] = element
  }

  return elements.filter((element): element is HTMLElement => Boolean(element))
}

function removeMatches(matches: HTMLElement[]): void {
  const parents = new Set<Node>()
  for (const match of matches) {
    const parent = match.parentNode
    if (!parent || !match.isConnected) continue
    parents.add(parent)
    while (match.firstChild) parent.insertBefore(match.firstChild, match)
    match.remove()
  }
  for (const parent of parents) parent.normalize()
}

function activateMatch(matches: HTMLElement[], currentIndex: number, scroll: boolean): void {
  for (const match of matches) match.classList.remove('cfa-find-current')
  const current = matches[currentIndex]
  if (!current) return
  current.classList.add('cfa-find-current')
  if (scroll) current.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
}

export function FindInPage({ rootRef, contentKey, onClose }: FindInPageProps) {
  const [query, setQuery] = useState('')
  const [count, setCount] = useState(0)
  const [currentIndex, setCurrentIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const matchesRef = useRef<HTMLElement[]>([])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useLayoutEffect(() => {
    const root = rootRef.current
    const trimmed = query.trim()
    removeMatches(matchesRef.current)
    matchesRef.current = []

    if (!root || !trimmed) {
      setCount(0)
      setCurrentIndex(0)
      return
    }

    const matches = wrapMatches(root, trimmed)
    matchesRef.current = matches
    setCount(matches.length)
    setCurrentIndex(0)
    activateMatch(matches, 0, true)

    return () => {
      removeMatches(matches)
      if (matchesRef.current === matches) matchesRef.current = []
    }
  }, [contentKey, query, rootRef])

  const move = (direction: 1 | -1) => {
    const matches = matchesRef.current
    if (!matches.length) return
    const activeIndex = matches.findIndex((match) => match.classList.contains('cfa-find-current'))
    const nextIndex = ((activeIndex >= 0 ? activeIndex : currentIndex) + direction + matches.length) % matches.length
    setCurrentIndex(nextIndex)
    // Navigation must scroll even when there is only one result and the index
    // remains zero, because React will not rerun an effect for unchanged state.
    activateMatch(matches, nextIndex, true)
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
          {query.trim() ? (count ? `${currentIndex + 1} / ${count}` : '无匹配') : '输入关键词'}
        </span>
        <button type="button" className="icon-button" aria-label="上一个匹配项" title="上一个匹配项" disabled={!count} onClick={() => move(-1)}><ChevronUp size={15} /></button>
        <button type="button" className="icon-button" aria-label="下一个匹配项" title="下一个匹配项" disabled={!count} onClick={() => move(1)}><ChevronDown size={15} /></button>
        <button type="button" className="icon-button" aria-label="关闭页内搜索" title="关闭页内搜索" onClick={onClose}><X size={15} /></button>
      </div>
    </div>
  )
}
