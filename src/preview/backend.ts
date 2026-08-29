import type {
  ApiKeyStatus,
  AssistantHistoryEntry,
  AttachmentContent,
  Backend,
  Correction,
  CorrectionAction,
  CorrectionState,
  CreateHighlightInput,
  DailyFocusResult,
  DocumentContent,
  HighlightIdInput,
  DocumentSummary,
  Formula,
  GeneratedNote,
  GitStatusResult,
  IndexReport,
  ParsedMarkdown,
  Repository,
  SearchHit,
  UpdateHighlightColorInput,
  UserHighlight,
  VerificationResult,
} from '../types'
import { pathMatchesScope } from '../lib/scopes'

const now = 1_722_000_000
const citation = { path: 'CFA L2/Quantitative Methods/Time Value of Money.md', heading: 'Compounding', block_id: null }
const level3Citation = { path: 'CFA L3/Portfolio Management.md', heading: 'Asset Allocation', block_id: null }

const previewDocument: DocumentContent = {
  repository_id: 1,
  relative_path: citation.path,
  title: 'Time Value of Money',
  content: `# Time Value of Money

> **Learning objective** — compare cash flows occurring at different points in time.

## Compounding

- <!-- cfa-formula -->
  For a present value $PV$, periodic rate $r$, and $N$ periods:

  $$FV_N = PV(1+r)^N$$

| Symbol | Meaning |
| --- | --- |
| $PV$ | Present value |
| $FV$ | Future value |

- Match the ==rate frequency== to the number of periods. ^frequency-rule
- Discount each irregular cash flow separately.

%%PP:level=1; topic="time value"%%

![[CFA L2/Quantitative Methods/Discounted Cash Flow.md#Discounting^dcf-rule|Discounting reference]]`,
  content_hash: 'browser-preview-tvm',
  mtime_ns: 1_722_000_000_000_000_000,
}

const level3Document: DocumentContent = {
  repository_id: 1,
  relative_path: level3Citation.path,
  title: 'Portfolio Management',
  content: '# Portfolio Management\n\n## Asset Allocation\n\nStrategic asset allocation connects objectives and constraints to portfolio exposures.',
  content_hash: 'browser-preview-level3',
  mtime_ns: 1_722_000_000_000_000_000,
}

const previewDocuments: DocumentSummary[] = [
  { repository_id: 1, relative_path: previewDocument.relative_path, title: previewDocument.title },
  { repository_id: 1, relative_path: 'CFA L2/Equity Investments.md', title: '权益' },
  { repository_id: 1, relative_path: level3Citation.path, title: 'Portfolio Management' },
  { repository_id: 1, relative_path: 'CFA L3\\Private Wealth.md', title: 'Private Wealth' },
  { repository_id: 1, relative_path: 'README.md', title: 'README' },
]

const byteOffset = (value: string, index: number) => new TextEncoder().encode(value.slice(0, index)).length

function parsePreviewMarkdown(markdown: string): ParsedMarkdown {
  const normalized = markdown.replace(/\r\n?/g, '\n')
  const embeds: ParsedMarkdown['embeds'] = []
  const highlights: ParsedMarkdown['highlights'] = []
  const property_spans: ParsedMarkdown['property_spans'] = []
  const markers: ParsedMarkdown['markers'] = []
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
    const match = line.match(/(?:^|\s|\]\])\^([A-Za-z0-9_-]+)\s*$/)
    return match ? [{ line: index + 1, id: match[1] }] : []
  })

  for (const [index, match] of [...normalized.matchAll(/<!-- cfa-formula -->/g)].entries()) {
    markers.push({
      start: byteOffset(normalized, match.index),
      end: byteOffset(normalized, match.index + match[0].length),
      anchor: `cfa-formula-${index + 1}`,
    })
  }

  const unclosed = [
    ['![[', ']]', 'unclosed Obsidian embed'],
    ['==', '==', 'unclosed highlight'],
    ['%%PP:', '%%', 'unclosed PP span'],
  ] as const
  for (const [open, close, message] of unclosed) {
    const start = normalized.lastIndexOf(open)
    if (start >= 0 && normalized.indexOf(close, start + open.length) < 0) diagnostics.push({ offset: byteOffset(normalized, start), message })
  }

  return { normalized, embeds, highlights, block_ids, property_spans, markers, diagnostics }
}

export function createPreviewBackend(): Backend {
  let repositories: Repository[] = [{ id: 1, name: 'CFA Notes (preview)', path: 'D:/preview/cfa-notes', created_at: now, updated_at: now }]
  let corrections: Correction[] = []
  let apiKeyConfigured = false
  let questionBankCredentialConfigured = false
  let dailyHistory = new Map<string, DailyFocusResult[]>([
    ['1:CFA L2', [{
      date: '2026-07-28',
      items: [{ title: 'Historical focus: duration', summary: 'Duration measures the first-order sensitivity of a bond price to a change in yield.', title_zh: '历史重点：duration', summary_zh: 'duration 衡量债券价格对 yield 变化的一阶敏感度。', citations: [citation] }],
    }]],
    ['1:CFA L3', [{
      date: '2026-07-27',
      items: [{ title: 'Historical focus: allocation', summary: 'Strategic asset allocation connects objectives and constraints to portfolio exposures.', title_zh: '历史重点：资产配置', summary_zh: '战略资产配置将目标与约束映射到组合敞口。', citations: [level3Citation] }],
    }]],
  ])
  let assistantHistory: AssistantHistoryEntry[] = []
  let formulas: Formula[] = [
    { id: 1, repository_id: 1, relative_path: citation.path, heading: 'Compounding', marker_index: 0, source_markdown: '- $FV_N = PV(1+r)^N$', source_hash: 'preview-hash-fv', ai_markdown: null, ai_model: null, enriched_at: null, created_at: now, updated_at: now },
    { id: 2, repository_id: 1, relative_path: citation.path, heading: 'Compounding', marker_index: 1, source_markdown: '- $PV = FV_N / (1+r)^N$', source_hash: 'preview-hash-pv', ai_markdown: null, ai_model: null, enriched_at: null, created_at: now, updated_at: now },
    { id: 3, repository_id: 1, relative_path: 'CFA L2/Equity Investments.md', heading: '估值', marker_index: 0, source_markdown: '- ==Buy== when the valuation supports it.\n\n  ![[pic_cf_build_up.png|438]]\n\n  $ROE = NI / Equity$', source_hash: 'preview-hash-roe', ai_markdown: null, ai_model: null, enriched_at: null, created_at: now, updated_at: now },
    { id: 4, repository_id: 1, relative_path: level3Citation.path, heading: 'Asset Allocation', marker_index: 0, source_markdown: '- $w_i = MV_i / MV_P$', source_hash: 'preview-hash-weight', ai_markdown: null, ai_model: null, enriched_at: null, created_at: now, updated_at: now },
    { id: 5, repository_id: 1, relative_path: 'CFA L2X/Should Not Match.md', heading: null, marker_index: 0, source_markdown: '- $x = 0$', source_hash: 'preview-hash-no-prefix-match', ai_markdown: null, ai_model: null, enriched_at: null, created_at: now, updated_at: now },
    // A knowledge point extracted from a `cfa-mock` span. Markers are preserved
// during indexing, so the stored markdown keeps the span exactly as written —
// mirroring what `extract_marked_formulas` produces for the same source.
    { id: 6, repository_id: 1, relative_path: level3Citation.path, heading: 'Rebalancing', marker_index: 1, source_markdown: '- <span class="cfa-mock">Rebalance when an asset class drifts beyond its tolerance band; calendar rebalancing sets fixed review dates.</span>', source_hash: 'preview-hash-mock-rebalance', ai_markdown: null, ai_model: null, enriched_at: null, created_at: now, updated_at: now },
  ]
  let nextId = 2
  let nextHighlightId = 1
  let nextAssistantHistoryId = 1
  let highlights: UserHighlight[] = []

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
      if (repository_id !== 1) throw { code: 'not_found', message: 'Preview document not found' }
      if (relative_path === previewDocument.relative_path) return previewDocument
      if (relative_path === level3Document.relative_path) return level3Document
      throw { code: 'not_found', message: 'Preview document not found' }
    },
    listHighlights: async ({ repository_id, relative_path }) => highlights.filter((item) => item.repository_id === repository_id && item.relative_path === relative_path),
    createHighlight: async (input: CreateHighlightInput) => {
      const highlight: UserHighlight = { id: nextHighlightId++, ...input, created_at: now, updated_at: now }
      highlights = [...highlights, highlight]
      return highlight
    },
    updateHighlightColor: async (input: UpdateHighlightColorInput) => {
      const current = highlights.find((item) => item.id === input.highlight_id && item.repository_id === input.repository_id)
      if (!current) throw { code: 'not_found', message: 'Highlight not found' }
      const updated = { ...current, color: input.color, updated_at: now }
      highlights = highlights.map((item) => item.id === input.highlight_id ? updated : item)
      return updated
    },
    deleteHighlight: async (input: HighlightIdInput) => {
      const exists = highlights.some((item) => item.id === input.highlight_id && item.repository_id === input.repository_id)
      if (!exists) throw { code: 'not_found', message: 'Highlight not found' }
      highlights = highlights.filter((item) => item.id !== input.highlight_id)
    },
    parseMarkdown: async ({ markdown }): Promise<ParsedMarkdown> => parsePreviewMarkdown(markdown),
    gitStatus: async (): Promise<GitStatusResult> => ({ dirty: false, entries: [] }),
    gitSync: async () => ({ status: 'synced', ahead: 0, behind: 1, detail: 'Browser preview fixture: synchronized to the remote branch' }),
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
    closeBehaviorStatus: async () => ({ behavior: 'quit' }),
    setCloseBehavior: async ({ behavior }) => ({ behavior }),
    showQuestionBank: async () => undefined,
    setQuestionBankBounds: async () => undefined,
    hideQuestionBank: async () => undefined,
    closeQuestionBank: async () => undefined,
    questionBankCredentialStatus: async () => ({ configured: questionBankCredentialConfigured, prompt: 'none' }),
    saveQuestionBankCredential: async () => {
      questionBankCredentialConfigured = true
      return { configured: true, prompt: 'none' }
    },
    dismissQuestionBankCredential: async () => ({ configured: questionBankCredentialConfigured, prompt: 'none' }),
    deleteQuestionBankCredential: async () => {
      questionBankCredentialConfigured = false
      return { configured: false, prompt: 'none' }
    },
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
    answerQuestion: async (input) => {
      const result = {
        verdict: 'mixed' as const,
        notes_answer: `Start by matching the interest-rate frequency to the cash-flow periods for ${input.text || 'the image question'}. Then identify the relevant timeline, apply the appropriate compounding or discounting relationship, and verify that the units are consistent before drawing the conclusion.`,
        notes_answer_zh: `首先为 ${input.text || '图片题目'} 匹配 interest-rate frequency 与 cash-flow periods。然后确认 timeline，应用相应的 compounding 或 discounting 关系，并在得出结论前检查 units 是否一致。`,
        llm_supplement: 'Model supplement: also check whether the quoted rate is nominal or effective and whether the question uses beginning-of-period or end-of-period cash flows.',
        llm_supplement_zh: '模型补充：还应检查 quoted rate 是 nominal 还是 effective，以及题目使用 beginning-of-period 还是 end-of-period cash flows。',
        citations: [citation],
      }
      assistantHistory = [{
        id: nextAssistantHistoryId++,
        repository_id: input.repository_id,
        kind: input.kind,
        question_text: input.text || 'Image question',
        image_count: input.images.length,
        result,
        created_at: now * 1000,
      }, ...assistantHistory]
      return result
    },
    listAssistantHistory: async ({ repository_id, limit }) => assistantHistory.filter((entry) => entry.repository_id === repository_id).slice(0, limit ?? assistantHistory.length),
    generateDailyFocus: async ({ repository_id, scope }) => {
      const scopeCitation = scope === 'CFA L3' ? level3Citation : citation
      const result = {
        date: '2026-07-29',
        items: Array.from({ length: 10 }, (_, index) => ({
          title: `${scope} daily focus ${index + 1}`,
          summary: `Review evidence from the ${scope} notes and distinguish note-grounded evidence from model knowledge.`,
          title_zh: `${scope} 每日重点 ${index + 1}`,
          summary_zh: `复习 ${scope} 笔记依据，并区分笔记依据和模型知识。`,
          citations: [scopeCitation],
        })),
      }
      const key = `${repository_id}:${scope}`
      const history = dailyHistory.get(key) ?? []
      dailyHistory = new Map(dailyHistory).set(key, [result, ...history.filter((item) => item.date !== result.date)])
      return result
    },
    listDailyFocusHistory: async ({ repository_id, scope, limit }) => {
      const history = dailyHistory.get(`${repository_id}:${scope}`) ?? []
      return history.slice(0, limit ?? history.length)
    },
    listFormulas: async ({ repository_id, scope }) => formulas.filter((formula) => formula.repository_id === repository_id && pathMatchesScope(formula.relative_path, scope)),
    enrichFormulasAi: async ({ repository_id, scope, config }) => {
      const pending = formulas.filter((formula) => formula.repository_id === repository_id && pathMatchesScope(formula.relative_path, scope) && !formula.ai_markdown)
      formulas = formulas.map((formula) => pending.some((item) => item.id === formula.id)
        ? { ...formula, ai_markdown: `## 考点说明\n\n${formula.source_markdown}\n\n请结合适用场景与变量含义复习。`, ai_model: config.model, enriched_at: now, updated_at: now }
        : formula)
      return { total: pending.length, completed: pending.length, remaining: 0, batches: pending.length ? 1 : 0 }
    },
  }
}
