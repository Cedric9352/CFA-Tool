import { CalendarDays, Languages, RefreshCw, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { errorMessage } from '../lib/tauri'
import type { AiConfig, Backend, Citation, DailyFocusItem, DailyFocusResult, ReadDocumentInput, Repository } from '../types'
import { ContentRenderer, InlineContentRenderer } from './ContentRenderer'

interface DailyViewProps {
  backend: Backend
  repositories: Repository[]
  aiConfig: AiConfig
  apiKeyConfigured: boolean
  onOpenDocument: (input: ReadDocumentInput) => void
  onOpenSettings: () => void
}

type DailyTab = 'today' | 'history'
type FocusLanguage = 'zh' | 'en'

export function DailyView({ backend, repositories, aiConfig, apiKeyConfigured, onOpenDocument, onOpenSettings }: DailyViewProps) {
  const [tab, setTab] = useState<DailyTab>('today')
  const [repositoryId, setRepositoryId] = useState<number | null>(repositories[0]?.id ?? null)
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
  const historyRequest = useRef(0)
  const generateRequest = useRef(0)

  const refreshHistory = async (targetRepositoryId: number) => {
    const request = ++historyRequest.current
    setHistoryBusy(true)
    setHistoryMessage('')
    try {
      const items = await backend.listDailyFocusHistory({ repository_id: targetRepositoryId, limit: 365 })
      if (request !== historyRequest.current) return
      setHistory(items)
      setSelectedDate((current) => current && items.some((item) => item.date === current) ? current : '')
    } catch (error) {
      if (request === historyRequest.current) setHistoryMessage(errorMessage(error))
    } finally {
      if (request === historyRequest.current) setHistoryBusy(false)
    }
  }

  const generate = async (force: boolean) => {
    if (repositoryId === null || !apiKeyConfigured) return
    const targetRepositoryId = repositoryId
    const request = ++generateRequest.current
    setBusy(true)
    setMessage('')
    try {
      const result = await backend.generateDailyFocus({ repository_id: targetRepositoryId, config: aiConfig, force })
      if (request !== generateRequest.current) return
      setFocus(result)
      await refreshHistory(targetRepositoryId)
    } catch (error) {
      if (request === generateRequest.current) setMessage(errorMessage(error))
    } finally {
      if (request === generateRequest.current) setBusy(false)
    }
  }

  useEffect(() => {
    setHistory([])
    setSelectedDate('')
    setSearch('')
    historyRequest.current += 1
    if (repositoryId !== null) void refreshHistory(repositoryId)
    // refreshHistory is deliberately tied to the selected repository.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backend, repositoryId])

  useEffect(() => {
    const timer = window.setInterval(() => setLocalDate(localDateKey()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    setFocus(null)
    generateRequest.current += 1
    if (repositoryId !== null && apiKeyConfigured) void generate(false)
    // generate is deliberately tied to the selected repository/configuration and local date.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repositoryId, apiKeyConfigured, aiConfig.base_url, aiConfig.model, aiConfig.reasoning_effort, localDate])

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
          <div><p className="eyebrow">Daily review</p><h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">每日重点</h1><p className="mt-2 text-sm text-muted">从全科笔记中提炼重点；当天结果保存在本地数据库。</p></div>
          <div className="flex flex-col gap-2 sm:items-end">
            <select className="form-control w-full sm:w-56" aria-label="每日重点知识库" value={repositoryId ?? ''} onChange={(event) => setRepositoryId(Number(event.target.value))}>{repositories.map((repository) => <option key={repository.id} value={repository.id}>{repository.name}</option>)}</select>
            <LanguageToggle language={language} onChange={setLanguage} />
            <button type="button" className="secondary-button" disabled={busy || repositoryId === null || !apiKeyConfigured} onClick={() => void generate(true)}><RefreshCw size={14} />重新生成</button>
          </div>
        </header>

        <div className="mb-5 flex w-fit rounded-xl bg-sidebar p-1" role="tablist" aria-label="每日重点视图">
          <button type="button" role="tab" aria-selected={tab === 'today'} className={`panel-tab ${tab === 'today' ? 'panel-tab-active' : ''}`} onClick={() => setTab('today')}>今日</button>
          <button type="button" role="tab" aria-selected={tab === 'history'} className={`panel-tab ${tab === 'history' ? 'panel-tab-active' : ''}`} onClick={() => setTab('history')}>历史</button>
        </div>

        {tab === 'today' ? (
          <>
            {!apiKeyConfigured ? <section className="rounded-2xl border border-gold/25 bg-panel p-8 text-center"><CalendarDays className="mx-auto text-gold" /><h2 className="mt-4 font-serif text-xl font-semibold text-ink">需要配置 LLM API Key</h2><p className="mt-2 text-sm text-muted">今日重点需要模型生成；历史记录仍可直接查看。</p><button type="button" className="primary-button mt-5" onClick={onOpenSettings}>去设置</button></section> : busy && !focus ? <p className="rounded-2xl border border-line bg-panel p-10 text-center text-sm text-muted" role="status">正在生成今日重点…</p> : message ? <p className="rounded-xl border border-danger/25 bg-danger/5 p-4 text-sm text-danger" role="alert">{message}</p> : focus ? <FocusList focus={focus} language={language} repositoryId={repositoryId!} onOpenDocument={onOpenDocument} /> : <p className="empty-state">选择知识库后生成今日重点。</p>}
          </>
        ) : (
          <section>
            <div className="mb-5 grid gap-3 rounded-2xl border border-line bg-panel p-4 sm:grid-cols-[200px_minmax(0,1fr)]">
              <select className="form-control" aria-label="历史日期" value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)}><option value="">全部日期</option>{history.map((entry) => <option key={entry.date} value={entry.date}>{entry.date} · {entry.items.length} 条</option>)}</select>
              <label className="relative"><span className="sr-only">搜索历史重点</span><Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input type="search" className="form-control w-full pl-9" aria-label="搜索历史重点" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索日期、标题或摘要" /></label>
              {!historyBusy && !historyMessage && <p className="text-xs text-muted sm:col-span-2" role="status">当前 {historyItems.length} 条 / 共 {totalHistoryItems} 条</p>}
            </div>
            {historyBusy ? <p className="rounded-2xl border border-line bg-panel p-10 text-center text-sm text-muted" role="status">正在加载历史记录…</p> : historyMessage ? <p className="rounded-xl border border-danger/25 bg-danger/5 p-4 text-sm text-danger" role="alert">{historyMessage}</p> : historyItems.length ? <ol className="grid gap-4 md:grid-cols-2">{historyItems.map((item, index) => <li key={`${item.date}:${item.title}:${index}`} className="rounded-2xl border border-line bg-panel p-5 shadow-soft"><p className="text-[11px] text-muted">{item.date}</p><h2 className="mt-1 font-serif text-lg font-semibold text-ink"><InlineContentRenderer content={focusTitle(item, language)} /></h2><div className="daily-focus-summary"><ContentRenderer content={focusSummary(item, language)} /></div><CitationButtons citations={item.citations} repositoryId={repositoryId!} onOpenDocument={onOpenDocument} /></li>)}</ol> : <p className="empty-state">{history.length ? '没有匹配的历史重点。' : '暂无历史重点，请先生成今日重点。'}</p>}
          </section>
        )}
      </div>
    </main>
  )
}

function localDateKey(date = new Date()) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` }
function LanguageToggle({ language, onChange }: { language: FocusLanguage; onChange: (language: FocusLanguage) => void }) { return <div className="inline-flex items-center gap-1 rounded-xl border border-line bg-panel p-1" role="group" aria-label="每日重点语言"><Languages size={14} className="mx-1 text-muted" /><button type="button" className={`panel-tab ${language === 'zh' ? 'panel-tab-active' : ''}`} aria-pressed={language === 'zh'} onClick={() => onChange('zh')}>中文</button><button type="button" className={`panel-tab ${language === 'en' ? 'panel-tab-active' : ''}`} aria-pressed={language === 'en'} onClick={() => onChange('en')}>English</button></div> }
function focusTitle(item: DailyFocusItem, language: FocusLanguage) { return language === 'zh' ? item.title_zh || item.title : item.title }
function focusSummary(item: DailyFocusItem, language: FocusLanguage) { return language === 'zh' ? item.summary_zh || item.summary : item.summary }
function FocusList({ focus, language, repositoryId, onOpenDocument }: { focus: DailyFocusResult; language: FocusLanguage; repositoryId: number; onOpenDocument: (input: ReadDocumentInput) => void }) { return <><div className="mb-5 flex items-center justify-between"><p className="text-xs text-muted">日期：{focus.date}</p><span className="tag">全科 {focus.items.length} 条</span></div><ol className="grid gap-4 md:grid-cols-2">{focus.items.map((item, index) => <li key={`${item.title}:${index}`} className="rounded-2xl border border-line bg-panel p-5 shadow-soft"><div className="flex items-start gap-3"><span className="grid size-7 shrink-0 place-items-center rounded-lg bg-ink font-mono text-xs text-paper">{index + 1}</span><div><h2 className="font-serif text-lg font-semibold text-ink"><InlineContentRenderer content={focusTitle(item, language)} /></h2><div className="daily-focus-summary"><ContentRenderer content={focusSummary(item, language)} /></div><CitationButtons citations={item.citations} repositoryId={repositoryId} onOpenDocument={onOpenDocument} /></div></div></li>)}</ol></> }
function citationLabel(citation: Citation) { return `${citation.path}${citation.heading ? `#${citation.heading}` : ''}${citation.block_id ? `^${citation.block_id}` : ''}` }
function CitationButtons({ citations, repositoryId, onOpenDocument }: { citations: Citation[]; repositoryId: number; onOpenDocument: (input: ReadDocumentInput) => void }) { if (!citations.length) return null; return <div className="mt-4 flex flex-wrap gap-1.5">{citations.map((citation, index) => <button key={`${citationLabel(citation)}:${index}`} type="button" className="prompt-chip max-w-full overflow-hidden text-ellipsis" onClick={() => onOpenDocument({ repository_id: repositoryId, relative_path: citation.path })}>来源：{citationLabel(citation)}</button>)}</div> }
