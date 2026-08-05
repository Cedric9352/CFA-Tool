import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createPreviewBackend } from '../preview/backend'
import type { ParsedMarkdown } from '../types'
import { Reader } from './Reader'

const MATCH_SELECTOR = '[data-cfa-find-match]'
const scrollTargets: Element[] = []

const documentFixture = {
  repository_id: 1,
  relative_path: 'notes/other.md',
  title: 'Real title',
  content: '# Real title\n\nGraham introduced value investing.\n\nGraham also wrote a book.\n\nA voting **cap** limits one shareholder.\n\nGrowth models use g, gross margin, going concern.',
  content_hash: 'hash',
  mtime_ns: 1,
}

beforeEach(() => {
  scrollTargets.length = 0
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
    scrollTargets.push(this)
  }
})

afterEach(() => {
  vi.restoreAllMocks()
})

function renderReader() {
  const backend = createPreviewBackend()
  const utils = render(<Reader backend={backend} document={documentFixture} loading={false} sidebarOpen onOpenSidebar={vi.fn()} />)
  return { backend, ...utils }
}

async function openFind() {
  fireEvent.keyDown(window, { key: 'f', ctrlKey: true })
  return await screen.findByLabelText('页内搜索关键词')
}

function matches(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(MATCH_SELECTOR))
}

describe('FindInPage DOM highlighting', () => {
  it('wraps exactly the full query in real elements and scrolls to it', async () => {
    const user = userEvent.setup()
    const { container } = renderReader()
    const input = await openFind()
    await user.type(input, 'Graham')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 / 2'))

    const found = matches(container)
    expect(found).toHaveLength(2)
    expect(found.map((match) => match.textContent)).toEqual(['Graham', 'Graham'])
    expect(found[0]).toHaveClass('cfa-find-current')
    expect(scrollTargets.at(-1)).toBe(found[0])
  })

  it('replaces incremental single-letter marks with the complete final query', async () => {
    const user = userEvent.setup()
    const { container } = renderReader()
    const input = await openFind()

    await user.type(input, 'g')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 / 10'))
    expect(matches(container)).toHaveLength(10)
    for (const match of matches(container)) expect(match.textContent?.toLocaleLowerCase()).toBe('g')

    await user.type(input, 'raham')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 / 2'))
    const found = matches(container)
    expect(found).toHaveLength(2)
    expect(found.map((match) => match.textContent)).toEqual(['Graham', 'Graham'])
    expect(container.querySelectorAll(`${MATCH_SELECTOR}:not(.cfa-find-current)`)).toHaveLength(1)
  })

  it('finds and navigates a phrase split across inline Markdown elements', async () => {
    const user = userEvent.setup()
    const { container } = renderReader()
    await waitFor(() => expect(container.querySelector('strong')).toHaveTextContent('cap'))
    const input = await openFind()
    await user.type(input, 'voting cap')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 / 1'))

    const fragments = matches(container)
    expect(fragments).toHaveLength(2)
    expect(fragments.map((match) => match.textContent).join('')).toBe('voting cap')
    expect(fragments[0]).toHaveAttribute('data-cfa-find-match', '0')
    expect(fragments[1]).toHaveAttribute('data-cfa-find-match', '0')
    expect(fragments.every((match) => match.classList.contains('cfa-find-current'))).toBe(true)
    expect(scrollTargets.at(-1)).toBe(fragments[0])

    const initialScrollCount = scrollTargets.length
    await user.keyboard('{Enter}')
    expect(screen.getByRole('status')).toHaveTextContent('1 / 1')
    expect(scrollTargets).toHaveLength(initialScrollCount + 1)
    expect(scrollTargets.at(-1)).toBe(fragments[0])
  })

  it('navigates between real match elements with Enter and Shift+Enter', async () => {
    const user = userEvent.setup()
    const { container } = renderReader()
    const input = await openFind()
    await user.type(input, 'Graham')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 / 2'))
    const found = matches(container)

    await user.keyboard('{Enter}')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('2 / 2'))
    expect(found[0]).not.toHaveClass('cfa-find-current')
    expect(found[1]).toHaveClass('cfa-find-current')
    expect(scrollTargets.at(-1)).toBe(found[1])

    await user.keyboard('{Shift>}{Enter}{/Shift}')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 / 2'))
    expect(found[0]).toHaveClass('cfa-find-current')
    expect(found[1]).not.toHaveClass('cfa-find-current')
    expect(scrollTargets.at(-1)).toBe(found[0])
  })

  it('unwraps every match when the query is cleared', async () => {
    const user = userEvent.setup()
    const { container } = renderReader()
    const input = await openFind()
    await user.type(input, 'Graham')
    await waitFor(() => expect(matches(container)).toHaveLength(2))

    await user.clear(input)
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('输入关键词'))
    expect(matches(container)).toHaveLength(0)
    expect(container).toHaveTextContent('Graham introduced value investing.')
    expect(container).toHaveTextContent('Graham also wrote a book.')
  })

  it('skips sr-only text and scrolls to the visible heading match', async () => {
    const user = userEvent.setup()
    const { container } = renderReader()
    const input = await openFind()
    await user.type(input, 'Real')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 / 1'))

    const found = matches(container)
    expect(found).toHaveLength(1)
    expect(found[0].closest('.sr-only')).toBeNull()
    expect(found[0].closest('[data-reader-title]')).not.toBeNull()
    expect(scrollTargets.at(-1)).toBe(found[0])

    const initialScrollCount = scrollTargets.length
    await user.keyboard('{Enter}')
    expect(screen.getByRole('status')).toHaveTextContent('1 / 1')
    expect(scrollTargets).toHaveLength(initialScrollCount + 1)
    expect(scrollTargets.at(-1)).toBe(found[0])
  })

  it('rebuilds match elements after parsed content replaces the raw DOM', async () => {
    let resolveParse: ((value: ParsedMarkdown) => void) | undefined
    const backend = createPreviewBackend()
    backend.parseMarkdown = vi.fn(() => new Promise<ParsedMarkdown>((resolve) => { resolveParse = resolve }))
    const user = userEvent.setup()
    const { container } = render(<Reader backend={backend} document={documentFixture} loading={false} sidebarOpen onOpenSidebar={vi.fn()} />)

    const input = await openFind()
    await user.type(input, 'Graham')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 / 2'))
    const rawMatches = matches(container)

    const parsedContent = documentFixture.content.replace('Graham introduced', '**Graham** introduced')
    await act(async () => {
      resolveParse?.({ normalized: parsedContent, embeds: [], highlights: [], block_ids: [], property_spans: [], diagnostics: [] })
    })
    await waitFor(() => {
      const rebuilt = matches(container)
      expect(rebuilt).toHaveLength(2)
      expect(rebuilt.every((match) => match.textContent === 'Graham')).toBe(true)
      expect(rebuilt.every((match) => match.isConnected)).toBe(true)
      expect(rebuilt[0]).toHaveClass('cfa-find-current')
      expect(rebuilt[0]).not.toBe(rawMatches[0])
    })
  })

  it('unwraps match elements when search closes', async () => {
    const user = userEvent.setup()
    const { container } = renderReader()
    const input = await openFind()
    await user.type(input, 'Graham')
    await waitFor(() => expect(matches(container)).toHaveLength(2))

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByLabelText('页内搜索关键词')).not.toBeInTheDocument())
    expect(matches(container)).toHaveLength(0)
    expect(container).toHaveTextContent('Graham introduced value investing.')
  })
})
