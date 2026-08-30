import {
  applyUserHighlights,
  getUserFormulaHighlightSelection,
  getUserHighlightSelection,
  removeUserHighlightWrappers,
} from './userHighlights'
import type { UserHighlight } from '../types'

function highlight(overrides: Partial<UserHighlight> = {}): UserHighlight {
  return {
    id: 1,
    repository_id: 1,
    relative_path: 'note.md',
    kind: 'text',
    color: 'yellow',
    exact_text: 'duration',
    prefix: 'The ',
    suffix: ' is important.',
    start_offset: 4,
    end_offset: 12,
    source_hash: 'hash',
    created_at: 1,
    updated_at: 1,
    ...overrides,
  }
}

describe('user highlights', () => {
  it('applies and removes a persisted highlight', () => {
    const root = document.createElement('div')
    root.innerHTML = '<p>The <strong>duration</strong> is important.</p>'
    document.body.appendChild(root)

    applyUserHighlights(root, [highlight()])
    const mark = root.querySelector('[data-cfa-user-highlight]')
    expect(mark).toHaveClass('cfa-user-highlight-yellow')
    expect(mark).toHaveTextContent('duration')

    removeUserHighlightWrappers(root)
    expect(root.querySelector('[data-cfa-user-highlight]')).not.toBeInTheDocument()
    expect(root).toHaveTextContent('The duration is important.')
    root.remove()
  })

  it('uses prefix and suffix to re-anchor a duplicate within a block', () => {
    const root = document.createElement('div')
    root.innerHTML = '<p>Other duration is unrelated; The duration is important.</p>'
    document.body.appendChild(root)

    applyUserHighlights(root, [highlight({ start_offset: 0 })])
    const marks = root.querySelectorAll('[data-cfa-user-highlight]')
    expect(marks).toHaveLength(1)
    expect(marks[0]).toHaveTextContent('duration')
    expect(marks[0].previousSibling).toHaveTextContent('Other duration is unrelated; The')
    root.remove()
  })

  it('captures a selected visible text quote with context', () => {
    const root = document.createElement('div')
    root.innerHTML = '<p>The duration is important.</p>'
    document.body.appendChild(root)
    const text = root.querySelector('p')!.firstChild!
    const range = document.createRange()
    range.setStart(text, 4)
    range.setEnd(text, 12)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    const result = getUserHighlightSelection(root)
    expect(result).toMatchObject({
      exact_text: 'duration',
      prefix: 'The ',
      suffix: ' is important.',
      start_offset: 4,
      end_offset: 12,
    })
    selection.removeAllRanges()
    root.remove()
  })

  it('captures the derivatives sentence inside a nested list item', () => {
    const root = document.createElement('div')
    root.innerHTML = '<ul><li>Two-period binominal model<ul><li>从后向前计算期望并折现，依次得到中间节点的value</li></ul></li></ul>'
    document.body.appendChild(root)
    const text = root.querySelectorAll('li')[1].firstChild!
    const exact = '从后向前计算期望并折现'
    const range = document.createRange()
    range.setStart(text, 0)
    range.setEnd(text, exact.length)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    expect(getUserHighlightSelection(root)).toMatchObject({
      kind: 'text',
      exact_text: exact,
      prefix: 'Two-period binominal model',
      suffix: '，依次得到中间节点的value',
      start_offset: 0,
      end_offset: exact.length,
    })
    selection.removeAllRanges()
    root.remove()
  })

  it('captures selected text inside an in-page search match', () => {
    const root = document.createElement('div')
    root.innerHTML = '<ul><li>Two-period binominal model<ul><li><span class="cfa-find-match">从后向前计算期望并折现</span>，依次得到中间节点的value</li></ul></li></ul>'
    document.body.appendChild(root)
    const text = root.querySelector('.cfa-find-match')!.firstChild!
    const exact = '从后向前计算期望并折现'
    const range = document.createRange()
    range.setStart(text, 0)
    range.setEnd(text, exact.length)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    expect(getUserHighlightSelection(root)).toMatchObject({
      kind: 'text',
      exact_text: exact,
      prefix: 'Two-period binominal model',
      suffix: '，依次得到中间节点的value',
      start_offset: 0,
      end_offset: exact.length,
    })
    selection.removeAllRanges()
    root.remove()
  })

  it('uses ancestor list context to restore the correct duplicate sentence', () => {
    const root = document.createElement('div')
    root.innerHTML = '<ul><li>Two-period binominal model<ul><li>从后向前计算期望并折现，依次得到中间节点的value</li></ul></li><li>Two-period binominal tree(American call)<ul><li>从后向前计算期望并折现，依次得到中间节点的value（持有至到期的价值）</li></ul></li></ul>'
    document.body.appendChild(root)
    const items = root.querySelectorAll('li li')
    const text = items[0].firstChild!
    const exact = '从后向前计算期望并折现'
    const range = document.createRange()
    range.setStart(text, 0)
    range.setEnd(text, exact.length)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    const captured = getUserHighlightSelection(root)!
    selection.removeAllRanges()

    applyUserHighlights(root, [highlight({
      exact_text: captured.exact_text,
      prefix: captured.prefix,
      suffix: captured.suffix,
      start_offset: captured.start_offset,
      end_offset: captured.end_offset,
    })])

    expect(items[0].querySelector('[data-cfa-user-highlight]')).toHaveTextContent(exact)
    expect(items[1].querySelector('[data-cfa-user-highlight]')).not.toBeInTheDocument()
    root.remove()
  })

  it('does not choose an ambiguous duplicate without distinguishing context', () => {
    const root = document.createElement('div')
    root.innerHTML = '<p>duration</p><p>duration</p>'
    document.body.appendChild(root)

    applyUserHighlights(root, [highlight({ prefix: '', suffix: '', start_offset: 0 })])
    expect(root.querySelectorAll('[data-cfa-user-highlight]')).toHaveLength(0)
    root.remove()
  })

  it('captures and applies a whole formula without changing the KaTeX tree', () => {
    const root = document.createElement('div')
    root.innerHTML = '<p>Before <span class="katex" data-cfa-formula-source="PV" data-cfa-formula-prefix="Before " data-cfa-formula-suffix=" after." data-cfa-formula-start="7" data-cfa-formula-end="11"><span class="katex-mathml">mathml</span><span class="katex-html">PV</span></span> after.</p>'
    document.body.appendChild(root)
    const formula = root.querySelector<HTMLElement>('.katex')!
    const originalChildren = formula.innerHTML

    expect(getUserFormulaHighlightSelection(root, formula)).toMatchObject({
      kind: 'formula',
      exact_text: 'PV',
      prefix: 'Before ',
      suffix: ' after.',
      start_offset: 7,
      end_offset: 11,
    })

    applyUserHighlights(root, [highlight({
      kind: 'formula',
      exact_text: 'PV',
      prefix: 'Before ',
      suffix: ' after.',
      start_offset: 7,
      end_offset: 11,
      color: 'purple',
    })])
    expect(formula).toHaveAttribute('data-cfa-user-highlight', 'formula')
    expect(formula).toHaveClass('cfa-user-formula-highlight', 'cfa-user-highlight-purple')
    expect(formula.innerHTML).toBe(originalChildren)

    removeUserHighlightWrappers(root)
    expect(formula).not.toHaveAttribute('data-cfa-user-highlight')
    expect(formula).not.toHaveClass('cfa-user-formula-highlight')
    expect(formula.innerHTML).toBe(originalChildren)
    root.remove()
  })

  it('uses formula context to distinguish duplicate formulas', () => {
    const root = document.createElement('div')
    root.innerHTML = '<span class="katex" data-cfa-formula-source="PV" data-cfa-formula-prefix="Other " data-cfa-formula-suffix=" first" data-cfa-formula-start="6" data-cfa-formula-end="10"></span><span class="katex" data-cfa-formula-source="PV" data-cfa-formula-prefix="Before " data-cfa-formula-suffix=" after." data-cfa-formula-start="30" data-cfa-formula-end="34"></span>'
    document.body.appendChild(root)

    applyUserHighlights(root, [highlight({
      kind: 'formula',
      exact_text: 'PV',
      prefix: 'Before ',
      suffix: ' after.',
      start_offset: 7,
      end_offset: 11,
    })])

    const formulas = root.querySelectorAll<HTMLElement>('.katex')
    expect(formulas[0]).not.toHaveAttribute('data-cfa-user-highlight')
    expect(formulas[1]).toHaveAttribute('data-cfa-user-highlight', 'formula')
    root.remove()
  })

  it('does not attach an orphaned formula highlight to a different identical formula', () => {
    const root = document.createElement('div')
    root.innerHTML = '<span class="katex" data-cfa-formula-source="PV" data-cfa-formula-prefix="Different " data-cfa-formula-suffix=" context" data-cfa-formula-start="80" data-cfa-formula-end="84"></span>'
    document.body.appendChild(root)

    applyUserHighlights(root, [highlight({
      kind: 'formula',
      exact_text: 'PV',
      prefix: 'Before ',
      suffix: ' after.',
      start_offset: 7,
      end_offset: 11,
    })])

    expect(root.querySelector('[data-cfa-user-highlight]')).not.toBeInTheDocument()
    root.remove()
  })

  it('skips duplicate formulas when their anchors remain ambiguous', () => {
    const root = document.createElement('div')
    root.innerHTML = '<span class="katex" data-cfa-formula-source="PV" data-cfa-formula-prefix="Same " data-cfa-formula-suffix=" context" data-cfa-formula-start="10" data-cfa-formula-end="14"></span><span class="katex" data-cfa-formula-source="PV" data-cfa-formula-prefix="Same " data-cfa-formula-suffix=" context" data-cfa-formula-start="20" data-cfa-formula-end="24"></span>'
    document.body.appendChild(root)

    applyUserHighlights(root, [highlight({
      kind: 'formula',
      exact_text: 'PV',
      prefix: 'Same ',
      suffix: ' context',
      start_offset: 12,
      end_offset: 16,
    })])

    expect(root.querySelector('[data-cfa-user-highlight]')).not.toBeInTheDocument()
    root.remove()
  })
})
