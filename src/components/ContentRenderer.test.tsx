import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { normalizeAssistantMarkdownMath } from '../lib/markdownMath'
import { createPreviewBackend } from '../preview/backend'
import type { ParsedMarkdown, UserHighlight } from '../types'
import { ContentRenderer, InlineContentRenderer, ParsedContentRenderer } from './ContentRenderer'

describe('ContentRenderer', () => {
  it('renders GFM tables and KaTeX from markdown', () => {
    const { container } = render(<ContentRenderer content={'## Formula\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n$PV$'} />)
    expect(screen.getByRole('heading', { name: 'Formula' })).toBeInTheDocument()
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(container.querySelector('.katex')).toBeInTheDocument()
  })

  it('decorates inline and display KaTeX roots with source anchors', () => {
    const content = 'Before $PV = FV/(1+r)^N$ after.\n\n$$\nR = D/P\n$$\n\nDone.'
    const { container } = render(<ContentRenderer content={content} />)
    const formulas = container.querySelectorAll<HTMLElement>('.katex[data-cfa-formula-source]')
    expect(formulas).toHaveLength(2)

    const inlineStart = content.indexOf('$PV')
    const inlineEnd = content.indexOf('$ after.') + 1
    expect(formulas[0]).toHaveAttribute('data-cfa-formula-source', 'PV = FV/(1+r)^N')
    expect(formulas[0]).toHaveAttribute('data-cfa-formula-prefix', 'Before ')
    expect(formulas[0]).toHaveAttribute('data-cfa-formula-start', String(inlineStart))
    expect(formulas[0]).toHaveAttribute('data-cfa-formula-end', String(inlineEnd))

    const displayStart = content.indexOf('$$')
    const displayEnd = content.indexOf('$$', displayStart + 2) + 2
    expect(formulas[1]).toHaveAttribute('data-cfa-formula-source', 'R = D/P')
    expect(formulas[1]).toHaveAttribute('data-cfa-formula-start', String(displayStart))
    expect(formulas[1]).toHaveAttribute('data-cfa-formula-end', String(displayEnd))
  })

  it('opens whole-formula highlighting from a KaTeX click', () => {
    const onUserFormulaClick = vi.fn()
    const { container } = render(
      <ContentRenderer content="Before $PV$ after." onUserFormulaClick={onUserFormulaClick} />,
    )
    const formula = container.querySelector<HTMLElement>('.katex[data-cfa-formula-source]')!

    fireEvent.click(formula.querySelector('.katex-html')!)

    expect(onUserFormulaClick).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'formula',
      exact_text: 'PV',
      prefix: 'Before ',
      suffix: ' after.',
      start_offset: 7,
      end_offset: 11,
    }))
  })

  it('applies a persisted formula highlight to the KaTeX root only', () => {
    const formulaHighlight: UserHighlight = {
      id: 9,
      repository_id: 1,
      relative_path: 'note.md',
      kind: 'formula',
      color: 'orange',
      exact_text: 'PV',
      prefix: 'Before ',
      suffix: ' after.',
      start_offset: 7,
      end_offset: 11,
      source_hash: 'hash',
      created_at: 1,
      updated_at: 1,
    }
    const { container, rerender } = render(
      <ContentRenderer content="Before $PV$ after." userHighlights={[formulaHighlight]} />,
    )
    const formula = container.querySelector<HTMLElement>('.katex')!

    expect(formula).toHaveAttribute('data-cfa-user-highlight', 'formula')
    expect(formula).toHaveClass('cfa-user-formula-highlight', 'cfa-user-highlight-orange')
    expect(formula.querySelector('.katex-html')).toBeInTheDocument()
    expect(formula.querySelector('.katex-mathml')).toBeInTheDocument()
    expect(formula.querySelector('mark')).not.toBeInTheDocument()

    rerender(<ContentRenderer content="Before $PV$ after." />)
    expect(formula).not.toHaveAttribute('data-cfa-user-highlight')
    expect(formula.querySelector('.katex-html')).toBeInTheDocument()
  })

  it('renders h4, h5 and h6 as visible headings with their level', () => {
    const content = '#### H4 title\n\n##### H5 title\n\n###### H6 title'
    render(<ContentRenderer content={content} />)
    const heading4 = screen.getByRole('heading', { name: 'H4 title', level: 4 })
    const heading5 = screen.getByRole('heading', { name: 'H5 title', level: 5 })
    const heading6 = screen.getByRole('heading', { name: 'H6 title', level: 6 })
    for (const heading of [heading4, heading5, heading6]) {
      expect(heading).toBeInTheDocument()
      expect(heading).toBeVisible()
    }
  })

  it('renders CFA formulas with subscripts rather than superscripts', () => {
    const { container } = render(<ContentRenderer content={'$V_E-P=(V-P)+(V_E-V)$'} />)
    expect(container.querySelector('.katex msub')).not.toBeNull()
    expect(container.querySelector('.katex msup')).toBeNull()
  })

  it('renders inline math in daily focus titles', () => {
    const { container } = render(<h2><InlineContentRenderer content={'Adjusted $R^2$ for model selection'} /></h2>)
    expect(container.querySelector('.katex msup')).not.toBeNull()
    expect(container.querySelector('h2 > p')).toBeNull()
  })

  it('repairs malformed assistant prose, percentages, currency math, and boxes', () => {
    expect(normalizeAssistantMarkdownMath("Use $current year's dividend per share$ and $free cash flow$.")).toBe("Use current year's dividend per share and free cash flow.")
    expect(normalizeAssistantMarkdownMath('Keep $D_1$, $R^2$, and $V_E-P=(V-P)+(V_E-V)$ as formulas.')).toBe('Keep $D_1$, $R^2$, and $V_E-P=(V-P)+(V_E-V)$ as formulas.')
    expect(normalizeAssistantMarkdownMath('Previous DPS = $2.00 \\times 30% = $0.60$.')).toBe('Previous DPS = $2.00 \\times 30\\% = 0.60$.')
    expect(normalizeAssistantMarkdownMath('结论：预期增加额为每股 \\boxed{\\0.10}$。')).toBe('结论：预期增加额为每股 **0.10**。')

    const { container } = render(<ContentRenderer repairProseMath content={'Previous DPS = $2.00 \\times 30% = $0.60$.'} />)
    expect(container.querySelectorAll('.katex')).toHaveLength(1)
    expect(container.querySelector('.katex')).toHaveTextContent('2.00×30%=0.60')
  })

  it('allows only the six CFA marker classes while sanitizing unsafe HTML', () => {
    const markers = ['cfa-error', 'cfa-conclusion', 'cfa-definition', 'cfa-exam', 'cfa-practice-pack', 'cfa-mock']
    const content = `${markers.map((className, index) => `<span class="${className}">marker-${index}</span>`).join('')}<span class="other-class">other</span><script>alert(1)</script><img src="x" onerror="alert(1)">`
    const { container } = render(<ContentRenderer content={content} />)
    markers.forEach((className, index) => expect(screen.getByText(`marker-${index}`)).toHaveClass(className))
    expect(screen.getByText('other')).toHaveAttribute('class', '')
    expect(container.querySelector('script')).not.toBeInTheDocument()
    expect(container.querySelector('img')).not.toBeInTheDocument()
  })

  it('applies persisted user highlights without changing static markdown markers', () => {
    const userHighlight: UserHighlight = {
      id: 7,
      repository_id: 1,
      relative_path: 'note.md',
      kind: 'text',
      color: 'blue',
      exact_text: 'duration',
      prefix: 'The ',
      suffix: ' is important.',
      start_offset: 4,
      end_offset: 12,
      source_hash: 'hash',
      created_at: 1,
      updated_at: 1,
    }
    const content = '<span class="cfa-mock">mock point</span>\n\n==static highlight==\n\nThe duration is important.'
    const encoder = new TextEncoder()
    const staticStart = encoder.encode(content.slice(0, content.indexOf('==static highlight=='))).length
    const parsed: ParsedMarkdown = {
      normalized: content,
      embeds: [],
      highlights: [{ start: staticStart, end: staticStart + encoder.encode('==static highlight==').length, text: 'static highlight' }],
      block_ids: [],
      property_spans: [],
      diagnostics: [],
    }
    const { container, rerender } = render(<ContentRenderer content={content} parsed={parsed} userHighlights={[userHighlight]} />)

    const userMark = container.querySelector('[data-cfa-user-highlight]')
    expect(userMark).toHaveClass('cfa-user-highlight-blue')
    expect(userMark).toHaveTextContent('duration')
    expect(screen.getByText('mock point')).toHaveClass('cfa-mock')
    expect(screen.getByText('static highlight').tagName).toBe('MARK')

    rerender(<ContentRenderer content={content} parsed={parsed} />)
    expect(container.querySelector('[data-cfa-user-highlight]')).not.toBeInTheDocument()
    expect(screen.getByText('static highlight').tagName).toBe('MARK')
  })

  it('loads image embeds through the backend and applies numeric width aliases', async () => {
    const backend = createPreviewBackend()
    const loadAttachment = vi.spyOn(backend, 'loadAttachment')
    const content = '![[chart.png|524]]'
    const parsed: ParsedMarkdown = {
      normalized: content,
      highlights: [],
      block_ids: [],
      property_spans: [],
      embeds: [{ start: 0, end: new TextEncoder().encode(content).length, target: { path: 'chart.png', heading: null, block_id: null }, alias: '524' }],
      diagnostics: [],
    }

    render(<ContentRenderer backend={backend} repositoryId={1} documentPath="notes/note.md" content={content} parsed={parsed} />)

    expect(screen.getByRole('status')).toHaveTextContent('正在加载图片')
    const image = await screen.findByRole('img', { name: 'chart.png' })
    expect(image).toHaveAttribute('width', '524')
    expect(image).toHaveAttribute('src', expect.stringMatching(/^data:image\/png;base64,/))
    expect(loadAttachment).toHaveBeenCalledWith({ repository_id: 1, document_path: 'notes/note.md', target: 'chart.png' })
  })

  it('shows an image placeholder when attachment loading fails', async () => {
    const backend = createPreviewBackend()
    backend.loadAttachment = vi.fn().mockRejectedValue(new Error('missing'))
    const content = '![[missing.png]]'
    const parsed: ParsedMarkdown = {
      normalized: content,
      highlights: [],
      block_ids: [],
      property_spans: [],
      embeds: [{ start: 0, end: new TextEncoder().encode(content).length, target: { path: 'missing.png', heading: null, block_id: null }, alias: null }],
      diagnostics: [],
    }

    render(<ContentRenderer backend={backend} repositoryId={1} documentPath="notes/note.md" content={content} parsed={parsed} />)

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('图片加载失败：missing.png（missing）'))
  })

  it('renders parsed Obsidian extensions as safe UI', () => {
    const content = 'See ==important==. ^rule\n\n%%PP:level=2%%\n\n![[notes/risk.md#VaR^formula|Risk formula]]'
    const encoded = new TextEncoder()
    const offset = (value: string) => encoded.encode(content.slice(0, content.indexOf(value))).length
    const parsed: ParsedMarkdown = {
      normalized: content,
      highlights: [{ start: offset('==important=='), end: offset('==important==') + encoded.encode('==important==').length, text: 'important' }],
      block_ids: [{ line: 1, id: 'rule' }],
      property_spans: [{ start: offset('%%PP:level=2%%'), end: offset('%%PP:level=2%%') + encoded.encode('%%PP:level=2%%').length, properties: { level: '2' }, raw: '%%PP:level=2%%' }],
      embeds: [{ start: offset('![[notes/risk.md'), end: content.length, target: { path: 'notes/risk.md', heading: 'VaR', block_id: 'formula' }, alias: 'Risk formula' }],
      diagnostics: [],
    }

    const { container } = render(<ContentRenderer content={content} parsed={parsed} />)
    expect(screen.getByText('important').tagName).toBe('MARK')
    expect(screen.getByLabelText('块锚点 rule')).toHaveAttribute('id', 'rule')
    expect(screen.getByLabelText('PP 属性')).toHaveTextContent('level=2')
    expect(screen.getByRole('link', { name: '嵌入引用：notes/risk.md#VaR^formula' })).toHaveTextContent('Risk formula')
    expect(container.querySelector('script')).not.toBeInTheDocument()
  })

  it('navigates an Obsidian local block link to an image block anchor', () => {
    const content = '![[pic_ec_cobb-douglas_mean1.png|291]]^8484ea\n\nTechnology shifts the [[#^8484ea|production function]] upward.'
    const embedText = '![[pic_ec_cobb-douglas_mean1.png|291]]'
    const parsed: ParsedMarkdown = {
      normalized: content,
      highlights: [],
      block_ids: [{ line: 1, id: '8484ea' }],
      property_spans: [],
      embeds: [{ start: 0, end: new TextEncoder().encode(embedText).length, target: { path: 'pic_ec_cobb-douglas_mean1.png', heading: null, block_id: null }, alias: '291' }],
      diagnostics: [],
    }
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView

    render(<ContentRenderer content={content} parsed={parsed} />)
    const anchor = screen.getByLabelText('块锚点 8484ea')
    fireEvent.click(screen.getByRole('link', { name: 'production function' }))

    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' })
    expect(anchor).toHaveClass('citation-target-flash')
  })

  it('ParsedContentRenderer flattens the formula bullet so it renders as a paragraph', async () => {
    const backend = createPreviewBackend()
    const { container } = render(
      <ParsedContentRenderer
        backend={backend}
        repositoryId={1}
        documentPath="CFA L2/Quantitative Methods.md"
        content={'- <!-- cfa-formula -->\n  $$FV_N = PV(1+r)^N$$'}
      />,
    )
    await waitFor(() => expect(container.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(1))
    // The leading bullet is stripped, so no list is drawn.
    expect(container.querySelector('ul, ol')).toBeNull()
    // The marker comment is invisible and the formula survives.
    expect(container).not.toHaveTextContent('cfa-formula')
    expect(container).toHaveTextContent('FV')
  })

  it('ParsedContentRenderer keeps nested-child indentation after flattening the bullet', async () => {
    const backend = createPreviewBackend()
    const { container } = render(
      <ParsedContentRenderer
        backend={backend}
        repositoryId={1}
        documentPath="CFA L2/Quantitative Methods.md"
        content={'- <!-- cfa-formula -->\n  Parent formula text.\n  - <span class="cfa-mock">Nested mock point.</span>\n  Parent tail.'}
      />,
    )
    await waitFor(() => expect(screen.getByText('Nested mock point.')).toBeInTheDocument())
    // The nested child's indentation survives, so it still renders as a list.
    expect(container.querySelector('ul')).not.toBeNull()
    // The preserved mock span keeps its marker class.
    expect(screen.getByText('Nested mock point.')).toHaveClass('cfa-mock')
    // Parent text continues to render and the marker comment stays invisible.
    expect(container).toHaveTextContent('Parent formula text.')
    expect(container).not.toHaveTextContent('cfa-formula')
  })
})
