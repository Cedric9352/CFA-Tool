import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent, RefObject } from 'react'

interface FindInPageProps {
  rootRef: RefObject<HTMLElement | null>
  contentKey: string
  onClose: () => void
}

interface TextSegment {
  node: Text
  start: number
  end: number
}

interface MatchLocation {
  segments: TextSegment[]
}

interface FindMatch {
  elements: HTMLElement[]
  anchor: HTMLElement
}

interface TextGroup {
  text: string
  nodes: Array<{ node: Text; start: number; end: number }>
}

const MATCH_ATTRIBUTE = 'data-cfa-find-match'
const MATCH_SELECTOR = `[${MATCH_ATTRIBUTE}]`
const TEXT_BLOCK_SELECTOR = '[data-reader-title], p, h1, h2, h3, h4, h5, h6, li, td, th, pre, blockquote'

function isHiddenText(element: Element | null): boolean {
  if (!element) return true
  if (element.closest(`.sr-only, .katex-mathml, ${MATCH_SELECTOR}`)) return true
  const ariaHidden = element.closest('[aria-hidden="true"]')
  if (ariaHidden && !ariaHidden.closest('.katex-html')) return true
  const style = window.getComputedStyle(element)
  if (style.display === 'none' || style.visibility === 'hidden') return true
  return style.opacity !== '' && Number(style.opacity) === 0
}

function collectMatches(root: HTMLElement, query: string): MatchLocation[] {
  const normalizedQuery = query.toLocaleLowerCase()
  if (!normalizedQuery) return []

  const groups = new Map<Element, TextGroup>()
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      if (!parent || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(parent.tagName) || isHiddenText(parent)) {
        return NodeFilter.FILTER_REJECT
      }
      return node.textContent ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    },
  })

  let node: Node | null
  while ((node = walker.nextNode())) {
    const textNode = node as Text
    const parent = textNode.parentElement!
    const closestBlock = parent.closest(TEXT_BLOCK_SELECTOR)
    const block = closestBlock && root.contains(closestBlock) ? closestBlock : parent
    const group = groups.get(block) ?? { text: '', nodes: [] }
    const start = group.text.length
    group.text += textNode.data
    group.nodes.push({ node: textNode, start, end: group.text.length })
    groups.set(block, group)
  }

  const matches: MatchLocation[] = []
  for (const group of groups.values()) {
    const lowerText = group.text.toLocaleLowerCase()
    let offset = 0
    while (true) {
      const start = lowerText.indexOf(normalizedQuery, offset)
      if (start < 0) break
      const end = start + query.length
      const segments = group.nodes.flatMap(({ node: textNode, start: nodeStart, end: nodeEnd }) => {
        if (nodeEnd <= start || nodeStart >= end) return []
        return [{
          node: textNode,
          start: Math.max(start, nodeStart) - nodeStart,
          end: Math.min(end, nodeEnd) - nodeStart,
        }]
      })
      if (segments.length) matches.push({ segments })
      offset = start + Math.max(query.length, 1)
    }
  }
  return matches
}

function wrapMatches(root: HTMLElement, query: string): FindMatch[] {
  const locations = collectMatches(root, query)
  const elements: HTMLElement[][] = Array.from({ length: locations.length }, () => [])

  // Work backwards so wrapping later segments cannot change any offsets that
  // still need to be used in the same text node.
  for (let matchIndex = locations.length - 1; matchIndex >= 0; matchIndex -= 1) {
    const segments = locations[matchIndex].segments
    for (let segmentIndex = segments.length - 1; segmentIndex >= 0; segmentIndex -= 1) {
      const segment = segments[segmentIndex]
      if (!segment.node.isConnected || !root.contains(segment.node)) continue
      const range = document.createRange()
      range.setStart(segment.node, segment.start)
      range.setEnd(segment.node, segment.end)
      const element = document.createElement('span')
      element.className = 'cfa-find-match'
      element.setAttribute(MATCH_ATTRIBUTE, String(matchIndex))
      range.surroundContents(element)
      elements[matchIndex].unshift(element)
    }
  }

  return elements.flatMap((matchElements) => matchElements.length
    ? [{ elements: matchElements, anchor: matchElements[0] }]
    : [])
}

function removeMatches(matches: FindMatch[]): void {
  const parents = new Set<Node>()
  for (const { elements } of matches) {
    for (const match of elements) {
      const parent = match.parentNode
      if (!parent || !match.isConnected) continue
      parents.add(parent)
      while (match.firstChild) parent.insertBefore(match.firstChild, match)
      match.remove()
    }
  }
  for (const parent of parents) parent.normalize()
}

function activateMatch(matches: FindMatch[], currentIndex: number, scroll: boolean): void {
  for (const match of matches) {
    for (const element of match.elements) element.classList.remove('cfa-find-current')
  }
  const current = matches[currentIndex]
  if (!current) return
  for (const element of current.elements) element.classList.add('cfa-find-current')
  if (scroll) {
    const reduced = document.documentElement.classList.contains('reduce-motion')
    current.anchor.scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
  }
}

export function FindInPage({ rootRef, contentKey, onClose }: FindInPageProps) {
  const [query, setQuery] = useState('')
  const [count, setCount] = useState(0)
  const [currentIndex, setCurrentIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const matchesRef = useRef<FindMatch[]>([])
  const currentIndexRef = useRef(0)
  const enterDirectionRef = useRef<1 | -1>(1)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useLayoutEffect(() => {
    const root = rootRef.current
    const trimmed = query.trim()
    removeMatches(matchesRef.current)
    matchesRef.current = []
    currentIndexRef.current = 0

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
    const nextIndex = (currentIndexRef.current + direction + matches.length) % matches.length
    currentIndexRef.current = nextIndex
    setCurrentIndex(nextIndex)
    activateMatch(matches, nextIndex, true)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    } else if (event.key === 'Enter') {
      enterDirectionRef.current = event.shiftKey ? -1 : 1
    }
  }

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    move(enterDirectionRef.current)
    enterDirectionRef.current = 1
  }

  return (
    <div className="sticky top-12 z-10 border-b border-line bg-panel/95 px-3 py-2 shadow-soft backdrop-blur-md" role="search" aria-label="在笔记中搜索">
      <form className="mx-auto flex max-w-[820px] items-center gap-2" onSubmit={onSubmit}>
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
      </form>
    </div>
  )
}
