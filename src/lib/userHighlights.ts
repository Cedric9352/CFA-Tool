import type { HighlightKind, UserHighlight } from '../types'

const TEXT_BLOCK_SELECTOR = '[data-reader-title], p, h1, h2, h3, h4, h5, h6, li, td, th, pre, blockquote'
const USER_HIGHLIGHT_SELECTOR = '[data-cfa-user-highlight]'
const FORMULA_SELECTOR = '.katex[data-cfa-formula-source]'
const FORMULA_HIGHLIGHT_CLASSES = [
  'cfa-user-highlight',
  'cfa-user-formula-highlight',
  'cfa-user-highlight-yellow',
  'cfa-user-highlight-green',
  'cfa-user-highlight-blue',
  'cfa-user-highlight-pink',
  'cfa-user-highlight-purple',
  'cfa-user-highlight-orange',
]

export interface UserHighlightSelection {
  kind: HighlightKind
  exact_text: string
  prefix: string
  suffix: string
  start_offset: number
  end_offset: number
  rect: DOMRect
}

interface TextSegment {
  node: Text
  start: number
  end: number
}

interface TextBlock {
  element: Element
  text: string
  segments: TextSegment[]
  ancestorPrefix: string
}

function isHiddenText(element: Element | null): boolean {
  if (!element) return true
  if (element.closest('.sr-only, .katex-mathml, .obsidian-image, .obsidian-embed')) return true
  if (element.closest('.katex')) return true
  const ariaHidden = element.closest('[aria-hidden="true"]')
  if (ariaHidden && !ariaHidden.closest('.katex-html')) return true
  const style = window.getComputedStyle(element)
  if (style.display === 'none' || style.visibility === 'hidden') return true
  return style.opacity !== '' && Number(style.opacity) === 0
}

function textElement(node: Node): Element | null {
  if (node.nodeType === Node.ELEMENT_NODE) return node as Element
  return node.parentElement
}

function blockForNode(root: Element, node: Node): Element | null {
  const element = textElement(node)
  const block = element?.closest(TEXT_BLOCK_SELECTOR)
  return block && root.contains(block) ? block : null
}

function appendListItemLabel(node: Node, parts: string[]): void {
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      parts.push(child.textContent ?? '')
      continue
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue
    const element = child as Element
    // Nested list contents belong to descendant items. Pruning the subtree here
    // keeps selection capture proportional to the ancestor path, not the note.
    if (element.matches('ul, ol') || isHiddenText(element)) continue
    appendListItemLabel(element, parts)
  }
}

function listItemLabel(item: Element, cache: WeakMap<Element, string>): string {
  const cached = cache.get(item)
  if (cached !== undefined) return cached
  const parts: string[] = []
  appendListItemLabel(item, parts)
  const label = parts.join('').replace(/\s+/g, ' ').trim()
  cache.set(item, label)
  return label
}

function ancestorListPrefix(element: Element, labelCache: WeakMap<Element, string>): string {
  const labels: string[] = []
  const currentItem = element.closest('li')
  let ancestor = currentItem?.parentElement?.closest('li') ?? null
  while (ancestor) {
    const label = listItemLabel(ancestor, labelCache)
    if (label) labels.push(label)
    ancestor = ancestor.parentElement?.closest('li') ?? null
  }
  return labels.reverse().join('\n')
}

function textBefore(block: TextBlock, offset: number): string {
  const localPrefix = block.text.slice(0, offset)
  if (!block.ancestorPrefix) return localPrefix
  return localPrefix ? `${block.ancestorPrefix}\n${localPrefix}` : block.ancestorPrefix
}

function collectTextBlocks(root: Element): TextBlock[] {
  const groups = new Map<Element, TextBlock>()
  const hiddenByElement = new WeakMap<Element, boolean>()
  const listItemLabels = new WeakMap<Element, string>()
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      if (!parent || !node.textContent) return NodeFilter.FILTER_REJECT
      let hidden = hiddenByElement.get(parent)
      if (hidden === undefined) {
        hidden = isHiddenText(parent)
        hiddenByElement.set(parent, hidden)
      }
      return hidden ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    },
  })

  let node: Node | null
  while ((node = walker.nextNode())) {
    const textNode = node as Text
    const block = blockForNode(root, textNode) ?? root
    const group = groups.get(block) ?? {
      element: block,
      text: '',
      segments: [],
      ancestorPrefix: ancestorListPrefix(block, listItemLabels),
    }
    const start = group.text.length
    group.text += textNode.data
    group.segments.push({ node: textNode, start, end: group.text.length })
    groups.set(block, group)
  }
  return [...groups.values()]
}

function allOccurrences(text: string, exact: string): number[] {
  if (!exact) return []
  const occurrences: number[] = []
  let from = 0
  while (from <= text.length) {
    const index = text.indexOf(exact, from)
    if (index < 0) break
    occurrences.push(index)
    from = index + Math.max(exact.length, 1)
  }
  return occurrences
}

function nearestOccurrence(text: string, exact: string, expected: number): number | null {
  const occurrences = allOccurrences(text, exact)
  if (!occurrences.length) return null
  return occurrences.sort((left, right) => Math.abs(left - expected) - Math.abs(right - expected))[0] ?? null
}

function boundaryOffset(block: Element, container: Node, offset: number): number {
  const range = document.createRange()
  range.selectNodeContents(block)
  try {
    range.setEnd(container, offset)
    return range.toString().length
  } catch {
    return 0
  }
}

function findSelectionBlock(root: HTMLElement, selection: Selection): TextBlock | null {
  const range = selection.getRangeAt(0)
  const startBlock = blockForNode(root, range.startContainer)
  const endBlock = blockForNode(root, range.endContainer)
  if (!startBlock || startBlock !== endBlock) return null
  // Build the text map only for the selected block. Walking the entire reader
  // here makes releasing a selection noticeably expensive on long notes.
  return collectTextBlocks(startBlock).find((group) => group.element === startBlock) ?? null
}

export function getUserHighlightSelection(root: HTMLElement): UserHighlightSelection | null {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed || !selection.toString().trim()) return null
  if (!root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return null

  const range = selection.getRangeAt(0)
  const block = findSelectionBlock(root, selection)
  if (!block) return null

  const exact = range.toString()
  const estimatedStart = boundaryOffset(block.element, range.startContainer, range.startOffset)
  const start = nearestOccurrence(block.text, exact, estimatedStart)
  if (start === null) return null
  const end = start + exact.length
  const contextLength = 96
  const rect = typeof range.getBoundingClientRect === 'function'
    ? range.getBoundingClientRect()
    : ({ top: 0, bottom: 0, left: 0, width: 0, height: 0 } as DOMRect)
  return {
    kind: 'text',
    exact_text: exact,
    prefix: textBefore(block, start).slice(-contextLength),
    suffix: block.text.slice(end, end + contextLength),
    start_offset: start,
    end_offset: end,
    rect,
  }
}

interface FormulaAnchorTarget {
  element: HTMLElement
  exactText: string
  prefix: string
  suffix: string
  startOffset: number
  endOffset: number
}

function formulaAnchorTarget(root: HTMLElement, target: Element): FormulaAnchorTarget | null {
  const element = target.closest<HTMLElement>(FORMULA_SELECTOR)
  if (!element || !root.contains(element)) return null
  const exactText = element.dataset.cfaFormulaSource?.trim() ?? ''
  const startOffset = Number(element.dataset.cfaFormulaStart)
  const endOffset = Number(element.dataset.cfaFormulaEnd)
  if (!exactText || !Number.isSafeInteger(startOffset) || !Number.isSafeInteger(endOffset) || endOffset <= startOffset) return null
  return {
    element,
    exactText,
    prefix: element.dataset.cfaFormulaPrefix ?? '',
    suffix: element.dataset.cfaFormulaSuffix ?? '',
    startOffset,
    endOffset,
  }
}

function formulaAnchorTargets(root: HTMLElement): FormulaAnchorTarget[] {
  return [...root.querySelectorAll<HTMLElement>(FORMULA_SELECTOR)]
    .flatMap((element) => {
      const target = formulaAnchorTarget(root, element)
      return target ? [target] : []
    })
}

export function getUserFormulaHighlightSelection(
  root: HTMLElement,
  target: Element,
): UserHighlightSelection | null {
  const formula = formulaAnchorTarget(root, target)
  if (!formula) return null
  const rect = typeof formula.element.getBoundingClientRect === 'function'
    ? formula.element.getBoundingClientRect()
    : ({ top: 0, bottom: 0, left: 0, width: 0, height: 0 } as DOMRect)
  return {
    kind: 'formula',
    exact_text: formula.exactText,
    prefix: formula.prefix,
    suffix: formula.suffix,
    start_offset: formula.startOffset,
    end_offset: formula.endOffset,
    rect,
  }
}

interface TextOccurrenceTarget {
  block: TextBlock
  start: number
  end: number
}

function chooseTextOccurrence(
  blocks: TextBlock[],
  highlight: UserHighlight,
): TextOccurrenceTarget | null {
  const candidates = blocks.flatMap((block) => allOccurrences(block.text, highlight.exact_text)
    .map((start) => ({
      block,
      start,
      end: start + highlight.exact_text.length,
    })))
  if (!candidates.length) return null
  if (candidates.length === 1) return candidates[0]

  const scored = candidates.map((target) => {
    const candidatePrefix = textBefore(target.block, target.start)
    const candidateSuffix = target.block.text.slice(target.end)
    const prefixMatches = Boolean(highlight.prefix) && candidatePrefix.endsWith(highlight.prefix)
    const suffixMatches = Boolean(highlight.suffix) && candidateSuffix.startsWith(highlight.suffix)
    const offsetMatches = target.start === highlight.start_offset && target.end === highlight.end_offset
    return {
      target,
      evidence: Number(prefixMatches) + Number(suffixMatches) + Number(offsetMatches),
      score: Number(prefixMatches) * 3 + Number(suffixMatches) * 3 + Number(offsetMatches),
      distance: Math.abs(target.start - highlight.start_offset),
    }
  }).filter((candidate) => candidate.evidence > 0)
    .sort((left, right) => right.score - left.score || left.distance - right.distance)

  const best = scored[0]
  const second = scored[1]
  if (!best || (second && best.score === second.score)) return null
  return best.target
}

function chooseFormulaTarget(
  targets: FormulaAnchorTarget[],
  highlight: UserHighlight,
): FormulaAnchorTarget | null {
  const candidates = targets.filter((target) => target.exactText === highlight.exact_text.trim())
  if (!candidates.length) return null

  const scored = candidates.map((target) => {
    const prefixMatches = Boolean(highlight.prefix) && target.prefix.endsWith(highlight.prefix)
    const suffixMatches = Boolean(highlight.suffix) && target.suffix.startsWith(highlight.suffix)
    const offsetMatches = target.startOffset === highlight.start_offset && target.endOffset === highlight.end_offset
    return {
      target,
      evidence: Number(prefixMatches) + Number(suffixMatches) + Number(offsetMatches),
      score: Number(prefixMatches) * 3 + Number(suffixMatches) * 3 + Number(offsetMatches),
      distance: Math.abs(target.startOffset - highlight.start_offset),
    }
  }).filter((candidate) => candidate.evidence > 0)
    .sort((left, right) => right.score - left.score || left.distance - right.distance)

  const best = scored[0]
  const second = scored[1]
  if (!best || (second && best.score === second.score)) return null
  return best.target
}

function segmentsForRange(block: TextBlock, start: number, end: number): TextSegment[] {
  return block.segments.flatMap((segment) => {
    if (segment.end <= start || segment.start >= end) return []
    return [{
      node: segment.node,
      start: Math.max(start, segment.start) - segment.start,
      end: Math.min(end, segment.end) - segment.start,
    }]
  })
}

export function removeUserHighlightWrappers(root: HTMLElement): void {
  const formulaHighlights = [...root.querySelectorAll<HTMLElement>(
    `${USER_HIGHLIGHT_SELECTOR}[data-cfa-user-highlight="formula"]`,
  )]
  for (const formula of formulaHighlights) {
    formula.classList.remove(...FORMULA_HIGHLIGHT_CLASSES)
    formula.removeAttribute('data-cfa-user-highlight')
    formula.removeAttribute('data-user-highlight-id')
    if (formula.getAttribute('title') === '点击修改颜色或取消高亮') formula.removeAttribute('title')
  }

  const wrappers = [...root.querySelectorAll<HTMLElement>(
    `${USER_HIGHLIGHT_SELECTOR}:not([data-cfa-user-highlight="formula"])`,
  )]
  const parents = new Set<Node>()
  for (const wrapper of wrappers) {
    const parent = wrapper.parentNode
    if (!parent) continue
    parents.add(parent)
    while (wrapper.firstChild) parent.insertBefore(wrapper.firstChild, wrapper)
    wrapper.remove()
  }
  for (const parent of parents) parent.normalize()
}

export function applyUserHighlights(root: HTMLElement, highlights: UserHighlight[]): void {
  removeUserHighlightWrappers(root)
  const textHighlights = highlights.filter((highlight) => highlight.kind === 'text')
  const blocks = textHighlights.length ? collectTextBlocks(root) : []
  const matches = textHighlights.flatMap((highlight) => {
    const occurrence = chooseTextOccurrence(blocks, highlight)
    return occurrence ? [{
      highlight,
      ...occurrence,
      segments: segmentsForRange(occurrence.block, occurrence.start, occurrence.end),
    }] : []
  })

  const accepted = new Map<Element, Array<{ start: number; end: number; highlight: UserHighlight; segments: TextSegment[] }>>()
  for (const match of matches.sort((left, right) => left.start - right.start || left.highlight.id - right.highlight.id)) {
    const current = accepted.get(match.block.element) ?? []
    if (current.some((item) => item.start < match.end && match.start < item.end)) continue
    current.push(match)
    accepted.set(match.block.element, current)
  }

  for (const groupMatches of accepted.values()) {
    for (const match of groupMatches.sort((left, right) => right.start - left.start)) {
      for (const segment of [...match.segments].reverse()) {
        if (!segment.node.isConnected) continue
        const range = document.createRange()
        range.setStart(segment.node, segment.start)
        range.setEnd(segment.node, segment.end)
        const wrapper = document.createElement('mark')
        wrapper.className = `cfa-user-highlight cfa-user-highlight-${match.highlight.color}`
        wrapper.setAttribute('data-cfa-user-highlight', 'text')
        wrapper.setAttribute('data-user-highlight-id', String(match.highlight.id))
        wrapper.setAttribute('title', '点击修改颜色或取消高亮')
        range.surroundContents(wrapper)
      }
    }
  }

  const formulaTargets = formulaAnchorTargets(root)
  for (const highlight of highlights.filter((item) => item.kind === 'formula')) {
    const target = chooseFormulaTarget(formulaTargets, highlight)
    if (!target || target.element.hasAttribute('data-cfa-user-highlight')) continue
    target.element.classList.add(
      'cfa-user-highlight',
      'cfa-user-formula-highlight',
      `cfa-user-highlight-${highlight.color}`,
    )
    target.element.setAttribute('data-cfa-user-highlight', 'formula')
    target.element.setAttribute('data-user-highlight-id', String(highlight.id))
    target.element.setAttribute('title', '点击修改颜色或取消高亮')
  }
}
