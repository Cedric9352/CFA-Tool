import { CheckCircle2, Eraser, FilePenLine, History, ImagePlus, Languages, MessageSquareText, Send, Sparkles, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { errorMessage } from '../lib/tauri'
import type { AiConfig, AnswerQuestionResult, AssistantHistoryEntry, AssistantRequestKind, Backend, Citation, Correction, CorrectionAction, DocumentContent, QuestionImage, ReadDocumentInput, Repository } from '../types'
import { ContentRenderer } from './ContentRenderer'

interface AssistantViewProps {
  backend: Backend
  repositories: Repository[]
  activeDocument: DocumentContent | null
  aiConfig: AiConfig
  apiKeyConfigured: boolean
  onOpenDocument: (input: ReadDocumentInput) => void
  onOpenSettings: () => void
}

type AssistantTab = 'exercise' | 'question' | 'history' | 'corrections'
type AnswerLanguage = 'zh' | 'en'
type SelectedImage = QuestionImage & { size: number; preview: string }

const MAX_IMAGES = 4
const MAX_IMAGE_SIZE = 5 * 1024 * 1024
const SUPPORTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']

export function AssistantView({ backend, repositories, activeDocument, aiConfig, apiKeyConfigured, onOpenDocument, onOpenSettings }: AssistantViewProps) {
  const [tab, setTab] = useState<AssistantTab>('exercise')
  const [repositoryId, setRepositoryId] = useState<number | null>(activeDocument?.repository_id ?? repositories[0]?.id ?? null)
  const [text, setText] = useState('')
  const [images, setImages] = useState<SelectedImage[]>([])
  const [result, setResult] = useState<AnswerQuestionResult | null>(null)
  const [resultStats, setResultStats] = useState<{ images: number; citations: number } | null>(null)
  const [language, setLanguage] = useState<AnswerLanguage>('zh')
  const [history, setHistory] = useState<AssistantHistoryEntry[]>([])
  const [expandedHistoryId, setExpandedHistoryId] = useState<number | null>(null)
  const [historyBusy, setHistoryBusy] = useState(false)
  const [historyMessage, setHistoryMessage] = useState('')
  const [corrections, setCorrections] = useState<Correction[]>([])
  const [originalText, setOriginalText] = useState('')
  const [replacementText, setReplacementText] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)
  const historyRequestRef = useRef(0)

  useEffect(() => {
    if (activeDocument) setRepositoryId(activeDocument.repository_id)
  }, [activeDocument])

  useEffect(() => {
    let active = true
    setCorrections([])
    if (!activeDocument) return () => { active = false }
    void backend.listCorrections({ repository_id: activeDocument.repository_id, status: null })
      .then((items) => { if (active) setCorrections(items.filter((item) => item.citation.path === activeDocument.relative_path)) })
      .catch(() => undefined)
    return () => { active = false }
  }, [activeDocument, backend])

  const refreshHistory = async (targetRepositoryId: number) => {
    const requestId = ++historyRequestRef.current
    setHistoryBusy(true)
    setHistoryMessage('')
    try {
      const entries = await backend.listAssistantHistory({ repository_id: targetRepositoryId, limit: 200 })
      if (historyRequestRef.current === requestId) setHistory(entries)
    } catch (error) {
      if (historyRequestRef.current === requestId) setHistoryMessage(errorMessage(error))
    } finally {
      if (historyRequestRef.current === requestId) setHistoryBusy(false)
    }
  }

  useEffect(() => {
    setHistory([])
    setExpandedHistoryId(null)
    if (repositoryId !== null) void refreshHistory(repositoryId)
    else {
      historyRequestRef.current += 1
      setHistoryBusy(false)
    }
    // refreshHistory is tied to the selected repository.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backend, repositoryId])

  const addImages = async (files: File[]) => {
    setMessage('')
    if (images.length + files.length > MAX_IMAGES) {
      setMessage(`最多只能添加 ${MAX_IMAGES} 张图片。`)
      return
    }
    const unsupported = files.find((file) => !SUPPORTED_IMAGE_TYPES.includes(file.type))
    if (unsupported) {
      setMessage(`不支持 ${unsupported.name} 的格式，仅支持 PNG、JPEG、WebP。`)
      return
    }
    const oversized = files.find((file) => file.size > MAX_IMAGE_SIZE)
    if (oversized) {
      setMessage(`${oversized.name} 超过每张 5 MiB 的限制。`)
      return
    }
    try {
      const next = await Promise.all(files.map(readImage))
      setImages((current) => [...current, ...next])
    } catch {
      setMessage('图片读取失败，请重新选择或粘贴。')
    }
  }

  const answer = async () => {
    if (repositoryId === null || (!text.trim() && images.length === 0)) return
    setBusy(true)
    setMessage('')
    setResult(null)
    setResultStats(null)
    const submittedImageCount = images.length
    try {
      const kind: AssistantRequestKind = tab === 'exercise' ? 'exercise' : 'question'
      const outcome = await backend.answerQuestion({
        repository_id: repositoryId,
        config: aiConfig,
        kind,
        text: text.trim(),
        images: images.map(({ name, mime, data_base64 }) => ({ name, mime, data_base64 })),
      })
      setResult(outcome)
      setResultStats({ images: submittedImageCount, citations: outcome.citations.length })
      await refreshHistory(repositoryId)
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const createCorrection = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!activeDocument) return
    setBusy(true)
    setMessage('')
    try {
      const correction = await backend.createCorrection({
        repository_id: activeDocument.repository_id,
        citation: { path: activeDocument.relative_path, heading: null, block_id: null },
        original_text: originalText,
        replacement_text: replacementText,
        reason,
      })
      setCorrections((items) => [correction, ...items])
      setOriginalText('')
      setReplacementText('')
      setReason('')
      setMessage('开放勘误已创建。')
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const transition = async (correction: Correction, action: CorrectionAction) => {
    setBusy(true)
    setMessage('')
    try {
      const updated = await backend.transitionCorrection({ correction_id: correction.id, action })
      setCorrections((items) => items.map((item) => item.id === updated.id ? updated : item))
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="min-h-0 flex-1 overflow-y-auto bg-canvas" id="main-content">
      <div className="mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
        <header className="mb-8">
          <p className="eyebrow">CFA study assistant</p>
          <h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">学习助手</h1>
          <p className="mt-2 text-sm leading-6 text-muted">先检索本地笔记；笔记不足时自动补充 CFA 限定模型知识，并明确分区标注。</p>
        </header>

        <div className="mb-5 flex w-fit rounded-xl bg-sidebar p-1" role="tablist" aria-label="学习助手模式">
          <Tab active={tab === 'exercise'} label="解题" icon={CheckCircle2} onClick={() => { setTab('exercise'); setResult(null); setResultStats(null); setMessage('') }} />
          <Tab active={tab === 'question'} label="提问" icon={MessageSquareText} onClick={() => { setTab('question'); setResult(null); setResultStats(null); setMessage('') }} />
          <Tab active={tab === 'history'} label="历史" icon={History} onClick={() => { setTab('history'); setMessage(''); if (repositoryId !== null) void refreshHistory(repositoryId) }} />
          <Tab active={tab === 'corrections'} label="勘误" icon={FilePenLine} onClick={() => { setTab('corrections'); setMessage('') }} />
        </div>

        {tab === 'history' ? (
          <AssistantHistory history={history} busy={historyBusy} message={historyMessage} expandedId={expandedHistoryId} language={language} repositoryId={repositoryId} onLanguage={setLanguage} onToggle={(id) => setExpandedHistoryId((current) => current === id ? null : id)} onOpenDocument={onOpenDocument} />
        ) : tab !== 'corrections' ? (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
            <section className="rounded-2xl border border-line bg-panel p-5 shadow-soft sm:p-7">
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div><h2 className="font-serif text-xl font-semibold text-ink">{tab === 'exercise' ? '粘贴题目' : '输入问题'}</h2><p className="mt-1 text-xs text-muted">{tab === 'exercise' ? '支持从网页、PDF 或题库复制完整题干与选项。' : '仅回答 CFA 与相关金融、会计、经济和数量问题。'}</p></div>
                <select className="form-control sm:w-52" aria-label="回答使用的知识库" value={repositoryId ?? ''} onChange={(event) => setRepositoryId(Number(event.target.value))}>
                  {repositories.map((repository) => <option key={repository.id} value={repository.id}>{repository.name}</option>)}
                </select>
              </div>
              <textarea className="form-control min-h-48 w-full resize-y text-sm leading-6" aria-label={tab === 'exercise' ? '题目' : '问题'} value={text} disabled={busy} onChange={(event) => setText(event.target.value)} onPaste={(event) => { const files = Array.from(event.clipboardData.items).filter((item) => item.kind === 'file').map((item) => item.getAsFile()).filter((file): file is File => file !== null); if (files.length) void addImages(files) }} placeholder={tab === 'exercise' ? '粘贴题干、选项及你希望重点分析的内容…' : '例如：为什么利率上升时可赎回债券的凸性会变差？'} />
              <div className="mt-3 flex flex-wrap items-center gap-2"><input ref={fileInputRef} className="sr-only" type="file" aria-label="选择题目图片" accept="image/png,image/jpeg,image/webp" multiple disabled={busy} onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ''; if (files.length) void addImages(files) }} /><button type="button" className="secondary-button min-h-8" disabled={busy || images.length >= MAX_IMAGES} onClick={() => fileInputRef.current?.click()}><ImagePlus size={14} />添加图片</button><button type="button" className="secondary-button min-h-8" disabled={busy || (!text.trim() && images.length === 0)} onClick={() => { setText(''); setImages([]) }}><Eraser size={14} />清空</button><span className="text-xs text-muted">PNG/JPEG/WebP，最多 4 张，每张 5 MiB；也可直接粘贴。</span></div>
              {images.length > 0 && <ul className="mt-3 grid gap-2 sm:grid-cols-2">{images.map((image, index) => <li key={`${image.name}:${index}`} className="flex items-center gap-3 rounded-xl border border-line bg-canvas p-2"><img src={image.preview} alt="" className="size-12 rounded-lg object-cover" /><div className="min-w-0 flex-1"><p className="truncate text-xs font-medium text-ink">{image.name}</p><p className="mt-0.5 text-[11px] text-muted">{image.mime.replace('image/', '').toUpperCase()} · {formatBytes(image.size)}</p></div><button type="button" className="secondary-button min-h-8 px-2" aria-label={`删除图片 ${image.name}`} disabled={busy} onClick={() => setImages((current) => current.filter((_, itemIndex) => itemIndex !== index))}><X size={14} /></button></li>)}</ul>}
              {!apiKeyConfigured && <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-gold/25 bg-gold/5 p-3 text-xs text-body"><span>尚未配置 LLM API Key。</span><button type="button" className="secondary-button min-h-8" onClick={onOpenSettings}>去设置</button></div>}
              <button type="button" className="primary-button mt-4" disabled={busy || repositoryId === null || (!text.trim() && images.length === 0) || !apiKeyConfigured} onClick={answer}><Send size={14} />{busy ? '正在检索并回答…' : '基于笔记回答'}</button>
              {message && <p className="mt-4 rounded-lg border border-danger/25 bg-danger/5 p-3 text-xs text-danger" role="alert">{message}</p>}
            </section>
            <aside className="rounded-2xl border border-line bg-panel p-5 lg:self-start"><Sparkles size={18} className="text-gold" /><h2 className="mt-3 font-serif text-lg font-semibold text-ink">回答规则</h2><ul className="mt-3 list-disc space-y-2 pl-4 text-xs leading-5 text-muted"><li>优先检索已索引笔记片段。</li><li>笔记结论与模型补充严格分开。</li><li>模型被限制为 CFA 及紧密相关领域。</li><li>笔记引用可点击回到原文。</li></ul></aside>
          </div>
        ) : <Corrections activeDocument={activeDocument} corrections={corrections} originalText={originalText} replacementText={replacementText} reason={reason} busy={busy} message={message} onOriginalText={setOriginalText} onReplacementText={setReplacementText} onReason={setReason} onCreate={createCorrection} onTransition={transition} />}

        {result && (tab === 'exercise' || tab === 'question') && repositoryId !== null && (
          <section className="mt-6 space-y-4" aria-live="polite">
            <div className="flex justify-end"><LanguageToggle language={language} onChange={setLanguage} label="当前回答语言" /></div>
            <AnswerSections result={result} stats={resultStats} language={language} repositoryId={repositoryId} onOpenDocument={onOpenDocument} />
          </section>
        )}
      </div>
    </main>
  )
}

function LanguageToggle({ language, onChange, label }: { language: AnswerLanguage; onChange: (language: AnswerLanguage) => void; label: string }) {
  return <div className="inline-flex items-center gap-1 rounded-xl border border-line bg-panel p-1" role="group" aria-label={label}><Languages size={14} className="mx-1 text-muted" /><button type="button" className={`panel-tab ${language === 'zh' ? 'panel-tab-active' : ''}`} aria-pressed={language === 'zh'} onClick={() => onChange('zh')}>中文</button><button type="button" className={`panel-tab ${language === 'en' ? 'panel-tab-active' : ''}`} aria-pressed={language === 'en'} onClick={() => onChange('en')}>English</button></div>
}

function AnswerSections({ result, stats, language, repositoryId, onOpenDocument }: { result: AnswerQuestionResult; stats: { images: number; citations: number } | null; language: AnswerLanguage; repositoryId: number; onOpenDocument: (input: ReadDocumentInput) => void }) {
  const notesAnswer = language === 'zh' ? result.notes_answer_zh || result.notes_answer : result.notes_answer
  const supplement = language === 'zh' ? result.llm_supplement_zh ?? result.llm_supplement : result.llm_supplement
  return <><div className="rounded-2xl border border-success/25 bg-panel p-5 shadow-soft sm:p-7"><div className="flex items-center justify-between gap-3"><h2 className="font-serif text-xl font-semibold text-ink">笔记依据</h2><span className="tag">{verdictLabel(result.verdict)}</span></div>{stats && <p className="result-stats">题图 {stats.images} 张 · 引用 {stats.citations} 条</p>}<div className="mt-4"><ContentRenderer content={notesAnswer} /></div><CitationButtons citations={result.citations} repositoryId={repositoryId} onOpenDocument={onOpenDocument} /></div>{supplement && <div className="rounded-2xl border border-gold/35 border-l-4 bg-gold/5 p-5 sm:p-7"><h2 className="font-serif text-xl font-semibold text-ink">模型补充</h2><p className="mt-1 text-xs font-semibold text-gold">非笔记来源，仅限 CFA 相关知识</p><div className="mt-4"><ContentRenderer content={supplement} /></div></div>}</>
}

function AssistantHistory({ history, busy, message, expandedId, language, repositoryId, onLanguage, onToggle, onOpenDocument }: { history: AssistantHistoryEntry[]; busy: boolean; message: string; expandedId: number | null; language: AnswerLanguage; repositoryId: number | null; onLanguage: (language: AnswerLanguage) => void; onToggle: (id: number) => void; onOpenDocument: (input: ReadDocumentInput) => void }) {
  return <section><div className="mb-5 flex flex-col justify-between gap-3 rounded-2xl border border-line bg-panel p-4 sm:flex-row sm:items-center"><div><h2 className="font-serif text-xl font-semibold text-ink">历史问答</h2><p className="mt-1 text-xs text-muted">回答保存在 portable SQLite 中，点击引用离开后仍可回来查看。</p></div><LanguageToggle language={language} onChange={onLanguage} label="历史回答语言" /></div>{busy ? <p className="rounded-2xl border border-line bg-panel p-10 text-center text-sm text-muted" role="status">正在加载历史问答…</p> : message ? <p className="rounded-xl border border-danger/25 bg-danger/5 p-4 text-sm text-danger" role="alert">{message}</p> : history.length && repositoryId !== null ? <ol className="space-y-3">{history.map((entry) => { const expanded = expandedId === entry.id; return <li key={entry.id} className="rounded-2xl border border-line bg-panel p-5 shadow-soft"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="tag tag-muted">{entry.kind === 'exercise' ? '解题' : '提问'}</span><span className="text-[11px] text-muted">{new Date(entry.created_at).toLocaleString('zh-CN')}</span>{entry.image_count > 0 && <span className="text-[11px] text-muted">题图 {entry.image_count} 张</span>}</div><p className="mt-3 line-clamp-3 whitespace-pre-wrap text-sm leading-6 text-ink">{entry.question_text}</p></div><button type="button" className="secondary-button shrink-0" aria-expanded={expanded} onClick={() => onToggle(entry.id)}>{expanded ? '收起回答' : '查看回答'}</button></div>{expanded && <div className="mt-5 space-y-4 border-t border-line pt-5"><AnswerSections result={entry.result} stats={{ images: entry.image_count, citations: entry.result.citations.length }} language={language} repositoryId={repositoryId} onOpenDocument={onOpenDocument} /></div>}</li> })}</ol> : <p className="empty-state">暂无历史问答。完成一次解题或提问后，回答会保存在这里。</p>}</section>
}

function readImage(file: File): Promise<SelectedImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => {
      if (typeof reader.result !== 'string') return reject(new Error('Invalid image data'))
      const comma = reader.result.indexOf(',')
      if (comma < 0) return reject(new Error('Invalid image data URL'))
      resolve({ name: file.name, mime: file.type, size: file.size, data_base64: reader.result.slice(comma + 1), preview: reader.result })
    }
    reader.readAsDataURL(file)
  })
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

function Tab({ active, label, icon: Icon, onClick }: { active: boolean; label: string; icon: typeof CheckCircle2; onClick: () => void }) { return <button type="button" role="tab" aria-selected={active} className={`panel-tab inline-flex items-center gap-1.5 ${active ? 'panel-tab-active' : ''}`} onClick={onClick}><Icon size={13} />{label}</button> }
function verdictLabel(verdict: AnswerQuestionResult['verdict']) { return { notes_supported: '笔记充分', notes_insufficient: '笔记不足', mixed: '笔记 + 补充' }[verdict] }
function citationLabel(citation: Citation) { return `${citation.path}${citation.heading ? `#${citation.heading}` : ''}${citation.block_id ? `^${citation.block_id}` : ''}` }
function CitationButtons({ citations, repositoryId, onOpenDocument }: { citations: Citation[]; repositoryId: number; onOpenDocument: (input: ReadDocumentInput) => void }) { if (!citations.length) return null; return <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">{citations.map((citation, index) => <button key={`${citationLabel(citation)}:${index}`} type="button" className="prompt-chip break-all text-left" onClick={() => onOpenDocument({ repository_id: repositoryId, relative_path: citation.path })}>来源：{citationLabel(citation)}</button>)}</div> }
function correctionStateLabel(state: Correction['state']) { return { open: '开放', accepted: '已接受', rejected: '已拒绝' }[state] }
function CorrectionActions({ correction, disabled, onTransition }: { correction: Correction; disabled: boolean; onTransition: (correction: Correction, action: CorrectionAction) => void }) { const actions: Partial<Record<Correction['state'], Array<{ action: CorrectionAction; label: string }>>> = { open: [{ action: 'accept', label: '接受' }, { action: 'reject', label: '拒绝' }], accepted: [{ action: 'reopen', label: '重新打开' }], rejected: [{ action: 'reopen', label: '重新打开' }] }; return <div className="mt-3 flex gap-2">{(actions[correction.state] ?? []).map(({ action, label }) => <button key={action} type="button" className="secondary-button min-h-8 flex-1" disabled={disabled} onClick={() => onTransition(correction, action)}>{label}</button>)}</div> }
function Corrections({ activeDocument, corrections, originalText, replacementText, reason, busy, message, onOriginalText, onReplacementText, onReason, onCreate, onTransition }: { activeDocument: DocumentContent | null; corrections: Correction[]; originalText: string; replacementText: string; reason: string; busy: boolean; message: string; onOriginalText: (value: string) => void; onReplacementText: (value: string) => void; onReason: (value: string) => void; onCreate: (event: React.FormEvent) => void; onTransition: (correction: Correction, action: CorrectionAction) => void }) { if (!activeDocument) return <section className="rounded-2xl border border-dashed border-line bg-panel p-10 text-center"><h2 className="font-serif text-xl font-semibold text-ink">先打开一篇笔记</h2><p className="mt-2 text-sm text-muted">勘误记录会绑定当前在知识库中打开的文档。</p></section>; return <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]"><form onSubmit={onCreate} className="space-y-3 rounded-2xl border border-line bg-panel p-5 shadow-soft"><div><h2 className="font-serif text-xl font-semibold text-ink">创建开放勘误</h2><p className="mt-1 break-all font-mono text-[10px] text-muted">{activeDocument.relative_path}</p></div><label className="block text-xs font-semibold text-ink">原文<textarea aria-label="原文" required rows={4} className="form-control mt-1.5 w-full resize-y font-normal" value={originalText} onChange={(event) => onOriginalText(event.target.value)} /></label><label className="block text-xs font-semibold text-ink">替换文本<textarea aria-label="替换文本" required rows={4} className="form-control mt-1.5 w-full resize-y font-normal" value={replacementText} onChange={(event) => onReplacementText(event.target.value)} /></label><label className="block text-xs font-semibold text-ink">原因<textarea aria-label="原因" required rows={3} className="form-control mt-1.5 w-full resize-y font-normal" value={reason} onChange={(event) => onReason(event.target.value)} /></label><button className="primary-button" disabled={busy}>创建开放勘误</button>{message && <p className="text-xs text-muted" role="status">{message}</p>}</form><div className="space-y-3">{corrections.map((correction) => <article key={correction.id} className="rounded-xl border border-line bg-panel p-4"><div className="flex justify-between"><span className="tag tag-muted">{correctionStateLabel(correction.state)}</span><span className="font-mono text-[9px] text-muted">#{correction.id}</span></div><p className="mt-3 text-xs text-body"><del>{correction.original_text}</del></p><p className="mt-1 text-xs font-medium text-ink">{correction.replacement_text}</p><p className="mt-2 text-[11px] leading-5 text-muted">{correction.reason}</p><CorrectionActions correction={correction} disabled={busy} onTransition={onTransition} /></article>)}{!corrections.length && <p className="rounded-xl border border-dashed border-line bg-panel p-8 text-center text-xs text-muted">当前文档没有勘误记录。</p>}</div></div> }
