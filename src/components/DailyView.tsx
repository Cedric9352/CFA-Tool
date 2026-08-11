import { CalendarDays, Languages, RefreshCw, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { defaultScope, extractScopes } from '../lib/scopes'
import { errorMessage } from '../lib/tauri'
import type { AiConfig, Backend, Citation, DailyFocusItem, DailyFocusResult, OpenDocumentHandler, Repository } from '../types'
import { ContentRenderer, InlineContentRenderer } from './ContentRenderer'
import { StudyScopePicker } from './StudyScopePicker'

interface DailyViewProps {
  backend: Backend
  repositories: Repository[]
  aiConfig: AiConfig
  apiKeyConfigured: boolean
  onOpenDocument: OpenDocumentHandler
  onOpenSettings: () => void
}

type DailyTab = 'today' | 'history'
type FocusLanguage = 'zh' | 'en'

export function DailyView({ backend, repositories, aiConfig, apiKeyConfigured, onOpenDocument, onOpenSettings }: DailyViewProps) {
  const [tab, setTab] = useState<DailyTab>('today')
  const [repositoryId, setRepositoryId] = useState<number | null>(repositories[0]?.id ?? null)
  const [scopes, setScopes] = useState<string[]>([])
  const [scope, setScope] = useState<string | null>(null)
  const [scopesRepositoryId, setScopesRepositoryId] = useState<number | null>(null)
  const [scopesLoading, setScopesLoading] = useState(false)
  const [scopeMessage, setScopeMessage] = useState('')
  const [focus, setFocus] = useState<DailyFocusResult | null>(null)
  const [history, setHistory] = useState<DailyFocusResult[]>([])
  const [selectedDate, setSelectedDate] = useState('')
  const [search, setSearch] = useState('')
  const [language, setLanguage] = useState<FocusLanguage>('zh')
  const [busy, setBusy] = useState(false)
  const [historyBusy, setHistoryBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [historyMessage, setHistoryMessage] = useState('')
  const [localDate, setLocalDate] = useState(() => localDateKey())
  const scopeRequest = useRef(0)
  const historyRequest = useRef(0)
  const generateRequest = useRef(0)
  const contextKey = repositoryId !== null && scope ? `${repositoryId}:${scope}` : ''
  const contextKeyRef = useRef(contextKey)
  contextKeyRef.current = contextKey

  useEffect(() => {
    if (repositoryId !== null && repositories.some((repository) => repository.id === repositoryId)) return
    setRepositoryId(repositories[0]?.id ?? null)
  }, [repositories, repositoryId])

  const refreshHistory = async (targetRepositoryId: number, targetScope: string, parentGenerateRequest?: number) => {
    const request = ++historyRequest.current
    const targetContext = `${targetRepositoryId}:${targetScope}`
    setHistoryBusy(true)
    setHistoryMessage('')
    try {
      const items = await backend.listDailyFocusHistory({ repository_id: targetRepositoryId, scope: targetScope, limit: 365 })
      if (request !== historyRequest.current || targetContext !== contextKeyRef.current || (parentGenerateRequest !== undefined && parentGenerateRequest !== generateRequest.current)) return
      setHistory(items)
      setSelectedDate((current) => current && items.some((item) => item.date === current) ? current : '')
    } catch (error) {
      if (request === historyRequest.current && targetContext === contextKeyRef.current && (parentGenerateRequest === undefined || parentGenerateRequest === generateRequest.current)) setHistoryMessage(errorMessage(error))
    } finally {
      if (request === historyRequest.current && targetContext === contextKeyRef.current && (parentGenerateRequest === undefined || parentGenerateRequest === generateRequest.current)) setHistoryBusy(false)
    }
  }

  const generate = async (force: boolean) => {
    if (repositoryId === null || !scope || scopesRepositoryId !== repositoryId || !apiKeyConfigured) return
    const targetRepositoryId = repositoryId
    const targetScope = scope
    const targetContext = `${targetRepositoryId}:${targetScope}`
    const request = ++generateRequest.current
    setBusy(true)
    setMessage('')
    try {
      const result = await backend.generateDailyFocus({ repository_id: targetRepositoryId, scope: targetScope, config: aiConfig, force })
      if (request !== generateRequest.current || targetContext !== contextKeyRef.current) return
      setFocus(result)
      await refreshHistory(targetRepositoryId, targetScope, request)
    } catch (error) {
      if (request === generateRequest.current && targetContext === contextKeyRef.current) setMessage(errorMessage(error))
    } finally {
      if (request === generateRequest.current && targetContext === contextKeyRef.current) setBusy(false)
    }
  }

  useEffect(() => {
    const request = ++scopeRequest.current
    historyRequest.current += 1
    generateRequest.current += 1
    setScopes([])
    setScope(null)
    setScopesRepositoryId(null)
    setScopesLoading(repositoryId !== null)
    setScopeMessage('')
    setFocus(null)
    setHistory([])
    setSelectedDate('')
    setSearch('')
    setBusy(false)
    setHistoryBusy(false)
    setMessage('')
    setHistoryMessage('')
    if (repositoryId === null) return
    backend.listDocuments({ repository_id: repositoryId }).then((documents) => {
      if (request !== scopeRequest.current) return
      const nextScopes = extractScopes(documents)
      setScopes(nextScopes)
      setScope(defaultScope(nextScopes))
      setScopesRepositoryId(repositoryId)
    }).catch((error) => {
      if (request === scopeRequest.current) setScopeMessage(errorMessage(error))
    }).finally(() => {
      if (request === scopeRequest.current) setScopesLoading(false)
    })
  }, [backend, repositoryId])

  useEffect(() => {
    setHistory([])
    setSelectedDate('')
    setSearch('')
    setHistoryBusy(false)
    setHistoryMessage('')
    historyRequest.current += 1
    if (repositoryId !== null && scope && scopesRepositoryId === repositoryId) void refreshHistory(repositoryId, scope)
    // refreshHistory is deliberately tied to the selected repository and scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backend, repositoryId, scope, scopesRepositoryId])

  useEffect(() => {
    const timer = window.setInterval(() => setLocalDate(localDateKey()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    setFocus(null)
    setBusy(false)
    setMessage('')
    generateRequest.current += 1
    if (repositoryId !== null && scope && scopesRepositoryId === repositoryId && apiKeyConfigured) void generate(false)
    // generate is deliberately tied to the selected repository, scope, configuration and local date.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repositoryId, scope, scopesRepositoryId, apiKeyConfigured, aiConfig.base_url, aiConfig.model, aiConfig.reasoning_effort, localDate])

  const historyItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return history
      .filter((entry) => !selectedDate || entry.date === selectedDate)
      .flatMap((entry) => entry.items.map((item) => ({ ...item, date: entry.date })))
      .filter((item) => !query || `${item.date} ${item.title} ${item.summary} ${item.title_zh} ${item.summary_zh}`.toLocaleLowerCase().includes(query))
  }, [history, search, selectedDate])

  const totalHistoryItems = useMemo(() => history.reduce((count, entry) => count + entry.items.length, 0), [history])

  return (
    <main className="min-h-0 flex-1 overflow-y-auto bg-canvas" id="main-content">
      <div className="mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
        <header className="mb-6 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div><p className="eyebrow">Daily review</p><h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">每日重点</h1><p className="mt-2 text-sm text-muted">从{scope ? ` ${scope} ` : '当前 CFA Level '}笔记中提炼重点；当天结果按 Level 保存在本地数据库。</p></div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
            <StudyScopePicker repositories={repositories} repositoryId={repositoryId} repositoryLabel="每日重点知识库" onRepositoryChange={setRepositoryId} scopes={scopes} scope={scope} scopeLabel="每日重点 CFA Level" scopesLoading={scopesLoading} onScopeChange={setScope} />
            <div className="flex flex-wrap justify-end gap-2"><LanguageToggle language={language} onChange={setLanguage} /><button type="button" className="secondary-button" disabled={busy || repositoryId === null || !scope || scopesRepositoryId !== repositoryId || !apiKeyConfigured} onClick={() => void generate(true)}><RefreshCw size={14} />重新生成</button></div>
          </div>
        </header>

        {scopeMessage && <p className="mb-5 rounded-xl border border-danger/25 bg-danger/5 p-4 text-sm text-danger" role="alert">{scopeMessage}</p>}
        {scopesLoading && <p className="empty-state" role="status">正在识别 CFA Level…</p>}
        {!scopesLoading && repositoryId !== null && scopesRepositoryId === repositoryId && !scopes.length && !scopeMessage && <p className="empty-state">未发现一级 CFA Level 目录，请先在知识库中添加并索引如 CFA L2、CFA L3 的目录。</p>}

        {scope && scopesRepositoryId === repositoryId && <><div className="mb-5 flex w-fit rounded-xl bg-sidebar p-1" role="tablist" aria-label="每日重点视图">
          <button type="button" role="tab" aria-selected={tab === 'today'} className={`panel-tab ${tab === 'today' ? 'panel-tab-active' : ''}`} onClick={() => setTab('today')}>今日</button>
          <button type="button" role="tab" aria-selected={tab === 'history'} className={`panel-tab ${tab === 'history' ? 'panel-tab-active' : ''}`} onClick={() => setTab('history')}>历史</button>
        </div>

        {tab === 'today' ? (
          <>
            {!apiKeyConfigured ? <section className="rounded-2xl border border-gold/25 bg-panel p-8 text-center"><CalendarDays className="mx-auto text-gold" /><h2 className="mt-4 font-serif text-xl font-semibold text-ink">需要配置 LLM API Key</h2><p className="mt-2 text-sm text-muted">今日重点需要模型生成；当前 {scope} 历史记录仍可直接查看。</p><button type="button" className="primary-button mt-5" onClick={onOpenSettings}>去设置</button></section> : busy && !focus ? <p className="rounded-2xl border border-line bg-panel p-10 text-center text-sm text-muted" role="status">正在生成 {scope} 今日重点…</p> : message ? <p className="rounded-xl border border-danger/25 bg-danger/5 p-4 text-sm text-danger" role="alert">{message}</p> : focus ? <FocusList focus={focus} scope={scope} language={language} repositoryId={repositoryId!} onOpenDocument={onOpenDocument} /> : <p className="empty-state">当前 {scope} 尚无今日重点。</p>}
          </>
        ) : (
          <section>
            <div className="mb-5 grid gap-3 rounded-2xl border border-line bg-panel p-4 sm:grid-cols-[200px_minmax(0,1fr)]">
              <select className="form-control" aria-label="历史日期" value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)}><option value="">全部日期</option>{history.map((entry) => <option key={entry.date} value={entry.date}>{entry.date} · {entry.items.length} 条</option>)}</select>
              <label className="relative"><span className="sr-only">搜索历史重点</span><Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input type="search" className="form-control w-full pl-9" aria-label="搜索历史重点" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索日期、标题或摘要" /></label>
              {!historyBusy && !historyMessage && <p className="text-xs text-muted sm:col-span-2" role="status">当前 {historyItems.length} 条 / 共 {totalHistoryItems} 条</p>}
            </div>
            {historyBusy ? <p className="rounded-2xl border border-line bg-panel p-10 text-center text-sm text-muted" role="status">正在加载 {scope} 历史记录…</p> : historyMessage ? <p className="rounded-xl border border-danger/25 bg-danger/5 p-4 text-sm text-danger" role="alert">{historyMessage}</p> : historyItems.length ? <ol className="grid gap-4 md:grid-cols-2">{historyItems.map((item, index) => <li key={`${item.date}:${item.title}:${index}`} className="rounded-2xl border border-line bg-panel p-5 shadow-soft"><p className="text-[11px] text-muted">{item.date}</p><h2 className="mt-1 font-serif text-lg font-semibold text-ink"><InlineContentRenderer content={focusTitle(item, language)} /></h2><div className="daily-focus-summary"><ContentRenderer content={focusSummary(item, language)} /></div><CitationButtons citations={item.citations} repositoryId={repositoryId!} onOpenDocument={onOpenDocument} /></li>)}</ol> : <p className="empty-state">{history.length ? `当前 ${scope} 没有匹配的历史重点。` : `当前 ${scope} 暂无历史重点，请先生成今日重点。`}</p>}
          </section>
        )}</>}
      </div>
    </main>
  )
}

function localDateKey(date = new Date()) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` }
function LanguageToggle({ language, onChange }: { language: FocusLanguage; onChange: (language: FocusLanguage) => void }) { return <div className="inline-flex items-center gap-1 rounded-xl border border-line bg-panel p-1" role="group" aria-label="每日重点语言"><Languages size={14} className="mx-1 text-muted" /><button type="button" className={`panel-tab ${language === 'zh' ? 'panel-tab-active' : ''}`} aria-pressed={language === 'zh'} onClick={() => onChange('zh')}>中文</button><button type="button" className={`panel-tab ${language === 'en' ? 'panel-tab-active' : ''}`} aria-pressed={language === 'en'} onClick={() => onChange('en')}>English</button></div> }
function focusTitle(item: DailyFocusItem, language: FocusLanguage) { return language === 'zh' ? item.title_zh || item.title : item.title }
function focusSummary(item: DailyFocusItem, language: FocusLanguage) { return language === 'zh' ? item.summary_zh || item.summary : item.summary }
function FocusList({ focus, scope, language, repositoryId, onOpenDocument }: { focus: DailyFocusResult; scope: string; language: FocusLanguage; repositoryId: number; onOpenDocument: OpenDocumentHandler }) { return <><div className="mb-5 flex items-center justify-between"><p className="text-xs text-muted">日期：{focus.date}</p><span className="tag">{scope} {focus.items.length} 条</span></div><ol className="grid gap-4 md:grid-cols-2">{focus.items.map((item, index) => <li key={`${item.title}:${index}`} className="rounded-2xl border border-line bg-panel p-5 shadow-soft"><div className="flex items-start gap-3"><span className="grid size-7 shrink-0 place-items-center rounded-lg bg-ink font-mono text-xs text-paper">{index + 1}</span><div><h2 className="font-serif text-lg font-semibold text-ink"><InlineContentRenderer content={focusTitle(item, language)} /></h2><div className="daily-focus-summary"><ContentRenderer content={focusSummary(item, language)} /></div><CitationButtons citations={item.citations} repositoryId={repositoryId} onOpenDocument={onOpenDocument} /></div></div></li>)}</ol></> }
function citationLabel(citation: Citation) { return `${citation.path}${citation.heading ? `#${citation.heading}` : ''}${citation.block_id ? `^${citation.block_id}` : ''}` }
function CitationButtons({ citations, repositoryId, onOpenDocument }: { citations: Citation[]; repositoryId: number; onOpenDocument: OpenDocumentHandler }) { if (!citations.length) return null; return <div className="mt-4 flex flex-wrap gap-1.5">{citations.map((citation, index) => <button key={`${citationLabel(citation)}:${index}`} type="button" className="prompt-chip max-w-full overflow-hidden text-ellipsis" onClick={() => onOpenDocument({ repository_id: repositoryId, relative_path: citation.path }, citation)}>来源：{citationLabel(citation)}</button>)}</div> }
