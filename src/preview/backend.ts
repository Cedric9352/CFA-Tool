import type {
  ApiKeyStatus,
  AttachmentContent,
  Backend,
  Correction,
  CorrectionAction,
  CorrectionState,
  DailyFocusResult,
  DocumentContent,
  DocumentSummary,
  GeneratedNote,
  GitStatusResult,
  IndexReport,
  ParsedMarkdown,
  Repository,
  SearchHit,
  VerificationResult,
} from '../types'

const now = 1_722_000_000
const citation = { path: 'Level I/Quantitative Methods/Time Value of Money.md', heading: 'Compounding', block_id: null }

const previewDocument: DocumentContent = {
  repository_id: 1,
  relative_path: citation.path,
  title: 'Time Value of Money',
  content: `# Time Value of Money

> **Learning objective** — compare cash flows occurring at different points in time.

## Compounding

For a present value $PV$, periodic rate $r$, and $N$ periods:

$$FV_N = PV(1+r)^N$$

| Symbol | Meaning |
| --- | --- |
| $PV$ | Present value |
| $FV$ | Future value |

- Match the ==rate frequency== to the number of periods. ^frequency-rule
- Discount each irregular cash flow separately.

%%PP:level=1; topic="time value"%%

![[Level I/Quantitative Methods/Discounted Cash Flow.md#Discounting^dcf-rule|Discounting reference]]`,
  content_hash: 'browser-preview-tvm',
  mtime_ns: 1_722_000_000_000_000_000,
}

const previewDocuments: DocumentSummary[] = [
  { repository_id: 1, relative_path: previewDocument.relative_path, title: previewDocument.title },
  { repository_id: 1, relative_path: 'CFA L2/Equity Investments.md', title: '权益' },
]

const byteOffset = (value: string, index: number) => new TextEncoder().encode(value.slice(0, index)).length

function parsePreviewMarkdown(markdown: string): ParsedMarkdown {
  const normalized = markdown.replace(/\r\n?/g, '\n')
  const embeds: ParsedMarkdown['embeds'] = []
  const highlights: ParsedMarkdown['highlights'] = []
  const property_spans: ParsedMarkdown['property_spans'] = []
  const diagnostics: ParsedMarkdown['diagnostics'] = []

  for (const match of normalized.matchAll(/!\[\[([^\n]*?)\]\]/g)) {
    const body = match[1]
    const [targetValue, alias] = body.split('|', 2)
    const blockMatch = targetValue.match(/\^([A-Za-z0-9_-]+)$/)
    const beforeBlock = blockMatch ? targetValue.slice(0, -blockMatch[0].length) : targetValue
    const headingIndex = beforeBlock.indexOf('#')
    const path = (headingIndex >= 0 ? beforeBlock.slice(0, headingIndex) : beforeBlock).trim()
    const heading = headingIndex >= 0 ? beforeBlock.slice(headingIndex + 1).trim() || null : null
    if (path && !path.split(/[\\/]/).includes('..')) {
      embeds.push({
        start: byteOffset(normalized, match.index),
        end: byteOffset(normalized, match.index + match[0].length),
        target: { path, heading, block_id: blockMatch?.[1] ?? null },
        alias: alias?.trim() || null,
      })
    }
  }

  for (const match of normalized.matchAll(/==([^\n]+?)==/g)) {
    highlights.push({ start: byteOffset(normalized, match.index), end: byteOffset(normalized, match.index + match[0].length), text: match[1] })
  }

  for (const match of normalized.matchAll(/%%PP:([^\n]*?)%%/g)) {
    const properties = Object.fromEntries(match[1].split(';').map((pair) => pair.trim()).filter(Boolean).map((pair) => {
      const separator = pair.indexOf('=')
      const key = pair.slice(0, separator).trim()
      const value = pair.slice(separator + 1).trim().replace(/^(['"])(.*)\1$/, '$2')
      return [key, value]
    }))
    property_spans.push({ start: byteOffset(normalized, match.index), end: byteOffset(normalized, match.index + match[0].length), properties, raw: match[0] })
  }

  const block_ids = normalized.split('\n').flatMap((line, index) => {
    const match = line.match(/(?:^|\s)\^([A-Za-z0-9_-]+)\s*$/)
    return match ? [{ line: index + 1, id: match[1] }] : []
  })

  const unclosed = [
    ['![[', ']]', 'unclosed Obsidian embed'],
    ['==', '==', 'unclosed highlight'],
    ['%%PP:', '%%', 'unclosed PP span'],
  ] as const
  for (const [open, close, message] of unclosed) {
    const start = normalized.lastIndexOf(open)
    if (start >= 0 && normalized.indexOf(close, start + open.length) < 0) diagnostics.push({ offset: byteOffset(normalized, start), message })
  }

  return { normalized, embeds, highlights, block_ids, property_spans, diagnostics }
}

export function createPreviewBackend(): Backend {
  let repositories: Repository[] = [{ id: 1, name: 'CFA Notes (preview)', path: 'D:/preview/cfa-notes', created_at: now, updated_at: now }]
  let corrections: Correction[] = []
  let apiKeyConfigured = false
  let dailyHistory: DailyFocusResult[] = [{
    date: '2026-07-28',
    items: [{ title: '历史重点：久期', summary: '久期衡量债券价格对收益率变化的一阶敏感度。', citations: [citation] }],
  }]
  let nextId = 2

  const transition = (state: CorrectionState, action: CorrectionAction): CorrectionState => {
    const transitions: Partial<Record<CorrectionState, Partial<Record<CorrectionAction, CorrectionState>>>> = {
      open: { accept: 'accepted', reject: 'rejected' },
      accepted: { reopen: 'open' },
      rejected: { reopen: 'open' },
    }
    return transitions[state]?.[action] ?? state
  }

  return {
    mode: 'browser-preview',
    defaultNotesPath: async () => 'D:/preview/cfa-notes',
    addRepository: async (input) => {
      const repository = { id: nextId++, name: input.name, path: input.path, created_at: now, updated_at: now }
      repositories = [...repositories, repository]
      return repository
    },
    listRepositories: async () => [...repositories],
    removeRepository: async ({ repository_id }) => {
      repositories = repositories.filter((repository) => repository.id !== repository_id)
    },
    indexRepository: async (): Promise<IndexReport> => ({ scanned: 2, added: 0, updated: 0, unchanged: 2, deleted: 0 }),
    listDocuments: async ({ repository_id }) => repository_id === 1 ? previewDocuments : [],
    searchDocuments: async ({ repository_id, query }) => {
      if (!query.trim() || (repository_id !== null && repository_id !== 1)) return []
      const haystack = `${previewDocument.title} ${previewDocument.content}`.toLocaleLowerCase()
      if (!haystack.includes(query.toLocaleLowerCase())) return []
      const hit: SearchHit = { document_id: 1, repository_id: 1, relative_path: previewDocument.relative_path, title: previewDocument.title, heading: 'Compounding', block_id: 'frequency-rule', excerpt: 'Present value, future value, and compounding…', score: 1 }
      return [hit]
    },
    readDocument: async ({ repository_id, relative_path }) => {
      if (repository_id !== 1 || relative_path !== previewDocument.relative_path) throw { code: 'not_found', message: 'Preview document not found' }
      return previewDocument
    },
    parseMarkdown: async ({ markdown }): Promise<ParsedMarkdown> => parsePreviewMarkdown(markdown),
    gitStatus: async (): Promise<GitStatusResult> => ({ dirty: false, entries: [] }),
    gitSync: async () => ({ status: 'fast_forwarded', ahead: 0, behind: 1, detail: 'Browser preview fixture: fast-forwarded one commit' }),
    loadAttachment: async ({ target }): Promise<AttachmentContent> => ({
      repository_id: 1,
      relative_path: `assets/${target}`,
      mime: 'image/png',
      data_base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      size: 68,
    }),
    createCorrection: async (input) => {
      const correction: Correction = { id: nextId++, ...input, state: 'open', created_at: now, updated_at: now }
      corrections = [...corrections, correction]
      return correction
    },
    transitionCorrection: async ({ correction_id, action }) => {
      const current = corrections.find((item) => item.id === correction_id)
      if (!current) throw { code: 'not_found', message: 'Correction not found' }
      const updated = { ...current, state: transition(current.state, action), updated_at: now }
      corrections = corrections.map((item) => item.id === correction_id ? updated : item)
      return updated
    },
    listCorrections: async ({ repository_id, status }) => corrections.filter((item) => (repository_id === null || item.repository_id === repository_id) && (status == null || item.state === status)),
    saveApiKey: async (): Promise<ApiKeyStatus> => {
      apiKeyConfigured = true
      return { configured: true }
    },
    deleteApiKey: async (): Promise<ApiKeyStatus> => {
      apiKeyConfigured = false
      return { configured: false }
    },
    apiKeyStatus: async (): Promise<ApiKeyStatus> => ({ configured: apiKeyConfigured }),
    testAiConnection: async ({ config }) => ({ model: config.model, latency_ms: 42, detail: 'Browser preview fixture connection succeeded.' }),
    generateNotes: async (input): Promise<GeneratedNote> => ({
      title: `${input.topic} — preview note`,
      markdown: `## ${input.topic}\n\nBrowser preview fixture generated this note from ${input.sources.length} source(s).`,
      citations: input.sources.map((source) => source.citation),
    }),
    verifyAnswer: async (input): Promise<VerificationResult> => ({
      notes_assessment: `笔记依据：当前答案已与 ${input.sources.length} 个笔记来源核对。`,
      external_assessment: '外部知识核验：预览模式未调用外部模型，仅展示契约字段。',
      verdict: input.answer.trim() ? 'preview_review' : 'missing_answer',
      citations: input.sources.map((source) => source.citation),
    }),
    answerQuestion: async (input) => ({
      verdict: 'mixed',
      notes_answer: `笔记依据：${input.text} 可先从货币时间价值与复利频率匹配的规则分析。`,
      llm_supplement: '模型补充（非笔记来源）：作答时还应检查题目给出的计息频率与报价口径。',
      citations: [citation],
    }),
    generateDailyFocus: async () => {
      const result = {
        date: '2026-07-29',
        items: Array.from({ length: 10 }, (_, index) => ({
          title: `每日重点 ${index + 1}`,
          summary: '匹配利率频率与现金流期间，并区分笔记依据和模型外部知识。',
          citations: [citation],
        })),
      }
      dailyHistory = [result, ...dailyHistory.filter((item) => item.date !== result.date)]
      return result
    },
    listDailyFocusHistory: async ({ repository_id, limit }) => repository_id === 1 ? dailyHistory.slice(0, limit ?? dailyHistory.length) : [],
  }
}
