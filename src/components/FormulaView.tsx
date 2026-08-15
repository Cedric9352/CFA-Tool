import { ChevronDown, ChevronLeft, ChevronRight, EyeOff, Search, Sparkles } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { defaultScope, extractScopes } from '../lib/scopes'
import { errorMessage } from '../lib/tauri'
import type { AiConfig, Backend, Formula, OpenDocumentHandler, Repository } from '../types'
import { ParsedContentRenderer } from './ContentRenderer'
import { StudyScopePicker } from './StudyScopePicker'

interface FormulaViewProps {
  backend: Backend
  repositories: Repository[]
  aiConfig: AiConfig
  apiKeyConfigured: boolean
  active?: boolean
  onOpenDocument: OpenDocumentHandler
  onOpenSettings: () => void
}

export function FormulaView({ backend, repositories, aiConfig, apiKeyConfigured, active = true, onOpenDocument, onOpenSettings }: FormulaViewProps) {
  const [repositoryId, setRepositoryId] = useState<number | null>(repositories[0]?.id ?? null)
  const [scopes, setScopes] = useState<string[]>([])
  const [scope, setScope] = useState<string | null>(null)
  const [scopesRepositoryId, setScopesRepositoryId] = useState<number | null>(null)
  const [scopesLoading, setScopesLoading] = useState(false)
  const [scopeMessage, setScopeMessage] = useState('')
  const [formulas, setFormulas] = useState<Formula[]>([])
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [search, setSearch] = useState('')
  const [maskMode, setMaskMode] = useState(false)
  const [revealed, setRevealed] = useState<ReadonlySet<number>>(new Set())
  const [enriching, setEnriching] = useState(false)
  const [subjectPath, setSubjectPath] = useState('')
  const scopeRequest = useRef(0)
  const listRequest = useRef(0)
  const workflowRequest = useRef(0)
  const mainRef = useRef<HTMLElement | null>(null)
  const scrollPositionsRef = useRef(new Map<string, number>())
  const contextKey = repositoryId !== null && scope ? `${repositoryId}:${scope}` : ''
  const contextKeyRef = useRef(contextKey)
  contextKeyRef.current = contextKey

  useLayoutEffect(() => {
    const main = mainRef.current
    if (!active || !main || !contextKey) return
    main.scrollTop = scrollPositionsRef.current.get(contextKey) ?? 0
  }, [active, contextKey])

  useEffect(() => {
    if (repositoryId !== null && repositories.some((repository) => repository.id === repositoryId)) return
    setRepositoryId(repositories[0]?.id ?? null)
  }, [repositories, repositoryId])

  const refresh = async (targetRepositoryId: number, targetScope: string) => {
    const request = ++listRequest.current
    const targetContext = `${targetRepositoryId}:${targetScope}`
    setLoading(true)
    setMessage('')
    try {
      const items = await backend.listFormulas({ repository_id: targetRepositoryId, scope: targetScope })
      if (request === listRequest.current && targetContext === contextKeyRef.current) setFormulas(items)
    } catch (error) {
      if (request === listRequest.current && targetContext === contextKeyRef.current) setMessage(errorMessage(error))
    } finally {
      if (request === listRequest.current && targetContext === contextKeyRef.current) setLoading(false)
    }
  }

  useEffect(() => {
    const request = ++scopeRequest.current
    listRequest.current += 1
    workflowRequest.current += 1
    setScopes([])
    setScope(null)
    setScopesRepositoryId(null)
    setScopesLoading(repositoryId !== null)
    setScopeMessage('')
    setFormulas([])
    setLoading(false)
    setMessage('')
    setEnriching(false)
    setRevealed(new Set())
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
    listRequest.current += 1
    workflowRequest.current += 1
    setFormulas([])
    setLoading(false)
    setMessage('')
    setEnriching(false)
    setRevealed(new Set())
    if (repositoryId !== null && scope && scopesRepositoryId === repositoryId) void refresh(repositoryId, scope)
    // refresh is deliberately tied to the selected repository and scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backend, repositoryId, scope, scopesRepositoryId])

  const enrichAi = async () => {
    if (repositoryId === null || !scope || scopesRepositoryId !== repositoryId || !apiKeyConfigured) return
    const targetRepositoryId = repositoryId
    const targetScope = scope
    const targetContext = `${targetRepositoryId}:${targetScope}`
    const request = ++workflowRequest.current
    setEnriching(true)
    setMessage('')
    try {
      const report = await backend.enrichFormulasAi({ repository_id: targetRepositoryId, scope: targetScope, config: aiConfig })
      if (request !== workflowRequest.current || targetContext !== contextKeyRef.current) return
      await refresh(targetRepositoryId, targetScope)
      if (request === workflowRequest.current && targetContext === contextKeyRef.current) setMessage(`AI 补全完成：已整理 ${report.completed} 条，剩余 ${report.remaining} 条。`)
    } catch (error) {
      if (request === workflowRequest.current && targetContext === contextKeyRef.current) setMessage(errorMessage(error))
    } finally {
      if (request === workflowRequest.current && targetContext === contextKeyRef.current) setEnriching(false)
    }
  }

  const subjects = useMemo(() => {
    const paths: string[] = []
    for (const formula of formulas) {
      if (!paths.includes(formula.relative_path)) paths.push(formula.relative_path)
    }
    return paths
  }, [formulas])

  useEffect(() => {
    if (!subjects.length) {
      setSubjectPath('')
      return
    }
    if (!subjects.includes(subjectPath)) setSubjectPath(subjects[0])
  }, [subjectPath, subjects])

  const activeSubjectIndex = Math.max(0, subjects.indexOf(subjectPath))
  const activeSubjectName = subjectLabel(subjectPath)
  const activeSubjectFormulas = useMemo(() => formulas.filter((formula) => formula.relative_path === subjectPath), [formulas, subjectPath])
  const groups = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    const filtered = activeSubjectFormulas.filter((formula) => !query
      || formula.source_markdown.toLocaleLowerCase().includes(query)
      || (formula.ai_markdown ?? '').toLocaleLowerCase().includes(query)
      || (formula.heading ?? '').toLocaleLowerCase().includes(query)
      || formula.relative_path.toLocaleLowerCase().includes(query))
    const byHeading = new Map<string, Formula[]>()
    for (const formula of filtered) {
      const key = formula.heading ?? ''
      byHeading.set(key, [...(byHeading.get(key) ?? []), formula])
    }
    return [...byHeading.entries()].map(([heading, items]) => ({ heading, items }))
  }, [activeSubjectFormulas, search])

  const totalShown = useMemo(() => groups.reduce((count, group) => count + group.items.length, 0), [groups])
  const selectSubject = (path: string) => {
    setSubjectPath(path)
    setSearch('')
    setRevealed(new Set())
    if (contextKey) scrollPositionsRef.current.set(contextKey, 0)
    const main = mainRef.current
    if (main && typeof main.scrollTo === 'function') main.scrollTo({ top: 0 })
  }

  return (
    <main
      ref={mainRef}
      className={`${active ? 'block' : 'hidden'} min-h-0 flex-1 overflow-y-auto bg-canvas`}
      id={active ? 'main-content' : undefined}
      aria-label="考点速查区"
      onScroll={(event) => {
        if (contextKey) scrollPositionsRef.current.set(contextKey, event.currentTarget.scrollTop)
      }}
    >
      <div className="mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
        <header className="mb-6 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div><p className="eyebrow">Exam-point handbook</p><h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">考点速查</h1><p className="mt-2 text-sm text-muted">只提取笔记中标记的公式与考点条目；AI 整理结果会持久保存。</p></div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
            <StudyScopePicker repositories={repositories} repositoryId={repositoryId} repositoryLabel="考点知识库" onRepositoryChange={setRepositoryId} scopes={scopes} scope={scope} scopeLabel="考点 CFA Level" scopesLoading={scopesLoading} onScopeChange={setScope} />
            <div className="flex flex-wrap justify-end gap-2"><button type="button" className={`panel-tab ${maskMode ? 'panel-tab-active' : ''}`} role="switch" aria-checked={maskMode} onClick={() => setMaskMode((value) => !value)}><EyeOff size={14} />遮挡自测</button><button type="button" className="secondary-button" disabled={enriching || repositoryId === null || !scope || scopesRepositoryId !== repositoryId || !apiKeyConfigured} onClick={() => void enrichAi()}><Sparkles size={14} />{enriching ? 'AI 补全中…' : 'AI 补全考点'}</button></div>
          </div>
        </header>

        {!apiKeyConfigured && <p className="mb-5 rounded-xl border border-gold/25 bg-panel p-3 text-xs text-muted">配置 LLM API Key 后可使用 AI 补全。<button type="button" className="prompt-chip ml-2" onClick={onOpenSettings}>去设置</button></p>}
        {scopeMessage && <p className="mb-5 rounded-xl border border-danger/25 bg-danger/5 p-4 text-sm text-danger" role="alert">{scopeMessage}</p>}
        {scopesLoading && <p className="empty-state" role="status">正在识别 CFA Level…</p>}
        {!scopesLoading && repositoryId !== null && scopesRepositoryId === repositoryId && !scopes.length && !scopeMessage && <p className="empty-state">未发现一级 CFA Level 目录，请先在知识库中添加并索引如 CFA L2、CFA L3 的目录。</p>}

        {scope && scopesRepositoryId === repositoryId && <div className="mb-5 grid gap-4 rounded-2xl border border-line bg-panel p-4 shadow-soft sm:p-5">
          {subjects.length > 0 && <div className="grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-stretch gap-2 sm:grid-cols-[3rem_minmax(0,1fr)_3rem]">
            <button type="button" className="grid place-items-center rounded-xl border border-line bg-canvas text-muted transition hover:border-gold/40 hover:bg-gold/5 hover:text-ink disabled:cursor-not-allowed disabled:opacity-30" aria-label="上一科" title={activeSubjectIndex > 0 ? `上一科：${subjectLabel(subjects[activeSubjectIndex - 1])}` : '已经是第一科'} disabled={activeSubjectIndex === 0} onClick={() => selectSubject(subjects[activeSubjectIndex - 1])}><ChevronLeft size={18} /></button>
            <label className="group relative min-w-0 cursor-pointer overflow-hidden rounded-xl border border-line bg-canvas px-4 py-3 transition hover:border-gold/40 hover:bg-gold/5">
              <span className="block text-[10px] font-semibold uppercase tracking-[0.18em] text-gold">当前科目</span>
              <span className="mt-1 flex min-w-0 items-center gap-2"><span className="min-w-0 flex-1 truncate font-serif text-base font-semibold text-ink sm:text-lg">{activeSubjectName}</span><ChevronDown size={16} className="shrink-0 text-muted transition group-hover:text-ink" /></span>
              <select className="absolute inset-0 size-full cursor-pointer opacity-0" aria-label="选择科目" value={subjectPath} onChange={(event) => selectSubject(event.target.value)}>{subjects.map((path) => <option key={path} value={path}>{subjectLabel(path)}</option>)}</select>
            </label>
            <button type="button" className="grid place-items-center rounded-xl border border-line bg-canvas text-muted transition hover:border-gold/40 hover:bg-gold/5 hover:text-ink disabled:cursor-not-allowed disabled:opacity-30" aria-label="下一科" title={activeSubjectIndex < subjects.length - 1 ? `下一科：${subjectLabel(subjects[activeSubjectIndex + 1])}` : '已经是最后一科'} disabled={activeSubjectIndex >= subjects.length - 1} onClick={() => selectSubject(subjects[activeSubjectIndex + 1])}><ChevronRight size={18} /></button>
          </div>}
          {!loading && !message && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs text-muted" role="status"><span>第 <strong className="font-semibold text-ink">{subjects.length ? activeSubjectIndex + 1 : 0}</strong> / {subjects.length} 科</span><span>本科 {activeSubjectFormulas.length} 条 · 全部 {formulas.length} 条</span></div>}
          <label className="relative"><span className="sr-only">搜索考点</span><Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input type="search" className="form-control w-full pl-9" aria-label="搜索考点" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`搜索 ${activeSubjectName || '当前科目'} 的考点或公式内容`} /></label>
          {!loading && !message && search.trim() && <p className="text-xs text-muted">找到 {totalShown} 条匹配结果</p>}
        </div>}

        {scope && scopesRepositoryId === repositoryId && <>{message && <p className="mb-5 rounded-xl border border-line bg-panel p-4 text-sm text-muted" role="status">{message}</p>}

        {loading ? <p className="rounded-2xl border border-line bg-panel p-10 text-center text-sm text-muted" role="status">正在加载考点…</p>
          : groups.length ? (
            <section>
              <h2 className="mb-3 font-serif text-lg font-semibold text-ink">{activeSubjectName}</h2>
              <div className="grid gap-4">
                {groups.map(({ heading, items }) => (
                  <div key={heading || '(文档级)'}>
                    <h3 className="mb-2 text-xs uppercase tracking-[0.14em] text-muted">{heading || '文档级考点'}</h3>
                    <ol className="grid gap-3 md:grid-cols-2">
                      {items.map((formula) => (
                        <FormulaCard key={formula.id} backend={backend} formula={formula} masked={maskMode && !revealed.has(formula.id)} onReveal={() => setRevealed((current) => new Set(current).add(formula.id))} onOpenSource={() => onOpenDocument({ repository_id: formula.repository_id, relative_path: formula.relative_path }, { heading: formula.heading, block_id: null })} />
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </section>
          )
          : <p className="empty-state">{formulas.length ? '当前科目没有匹配的考点。' : `当前 ${scope} 暂无考点，请先在知识库视图中索引笔记。`}</p>}</>}
      </div>
    </main>
  )
}

function subjectLabel(path: string) {
  return path.split(/[\\/]/).pop()?.replace(/\.md$/i, '') || path
}

interface FormulaCardProps {
  backend: Backend
  formula: Formula
  masked: boolean
  onReveal: () => void
  onOpenSource: () => void
}

function FormulaCard({ backend, formula, masked, onReveal, onOpenSource }: FormulaCardProps) {
  const sourceLabel = `${formula.relative_path}${formula.heading ? `#${formula.heading}` : ''}`
  return (
    <li className="rounded-2xl border border-line bg-panel p-5 shadow-soft">
      {masked
        ? <button type="button" className="grid w-full place-items-center rounded-xl border border-dashed border-line bg-canvas px-4 py-8 text-sm text-muted" aria-label="显示被遮挡的考点" onClick={onReveal}><EyeOff size={16} className="mb-2" />考点已遮挡，点击显示</button>
        : <DeferredFormulaContent backend={backend} formula={formula} />}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {formula.ai_markdown && <span className="tag">AI 已整理</span>}
        <button type="button" className="prompt-chip max-w-full overflow-hidden text-ellipsis" onClick={onOpenSource}>来源：{sourceLabel}</button>
      </div>
    </li>
  )
}

function DeferredFormulaContent({ backend, formula }: { backend: Backend; formula: Formula }) {
  const container = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined')

  useEffect(() => {
    if (visible || typeof IntersectionObserver === 'undefined' || !container.current) return
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      setVisible(true)
      observer.disconnect()
    }, { rootMargin: '1000px 0px' })
    observer.observe(container.current)
    return () => observer.disconnect()
  }, [visible])

  return (
    <div ref={container} className={visible ? undefined : 'min-h-28'}>
      {visible && <ParsedContentRenderer content={formula.ai_markdown ?? formula.source_markdown} backend={backend} repositoryId={formula.repository_id} documentPath={formula.relative_path} repairProseMath={Boolean(formula.ai_markdown)} />}
    </div>
  )
}
