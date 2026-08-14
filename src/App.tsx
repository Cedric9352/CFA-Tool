import { useCallback, useEffect, useRef, useState } from 'react'
import { AppNav } from './components/AppNav'
import { AssistantView } from './components/AssistantView'
import { Brand } from './components/Brand'
import { DailyView } from './components/DailyView'
import { FormulaView } from './components/FormulaView'
import { LibrarySidebar } from './components/LibrarySidebar'
import { QuestionBankView } from './components/QuestionBankView'
import { Reader } from './components/Reader'
import { SettingsView } from './components/SettingsView'
import { applySettings, loadSettings, saveSettings } from './lib/settings'
import { errorMessage } from './lib/tauri'
import type { ApiKeyStatus, AppView, Backend, DocumentContent, ReadDocumentInput, Repository, ScrollTarget, StoredSettings } from './types'

interface AppProps {
  backend: Backend
}

interface BootstrapData {
  repositories: Repository[]
  apiKeyStatus: ApiKeyStatus
  defaultNotesPath: string
}

export default function App({ backend }: AppProps) {
  const [view, setView] = useState<AppView>('library')
  const [bootstrap, setBootstrap] = useState<BootstrapData | null>(null)
  const [bootstrapError, setBootstrapError] = useState('')
  const [activeDocument, setActiveDocument] = useState<DocumentContent | null>(null)
  const [documentLoading, setDocumentLoading] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [scrollTarget, setScrollTarget] = useState<{ target: ScrollTarget; seq: number } | null>(null)
  const scrollSequence = useRef(0)
  const [settings, setSettings] = useState<StoredSettings>(() => loadSettings())
  const [formulasVisited, setFormulasVisited] = useState(false)

  useEffect(() => applySettings(settings), [settings])
  useEffect(() => { if (view === 'formulas') setFormulasVisited(true) }, [view])
  useEffect(() => { if (!settings.ui.show_daily_focus && view === 'daily') setView('library') }, [settings.ui.show_daily_focus, view])

  useEffect(() => {
    void backend.setCloseBehavior({ behavior: settings.ui.close_behavior })
      .catch((error) => setBootstrapError(errorMessage(error)))
  }, [backend, settings.ui.close_behavior])

  useEffect(() => {
    let active = true
    setBootstrapError('')
    Promise.all([
      backend.listRepositories(),
      backend.apiKeyStatus(),
      backend.defaultNotesPath(),
    ]).then(([repositories, apiKeyStatus, defaultNotesPath]) => {
      if (active) setBootstrap({ repositories, apiKeyStatus, defaultNotesPath })
    }).catch((error) => {
      if (active) setBootstrapError(errorMessage(error))
    })
    return () => { active = false }
  }, [backend])

  const selectQuestionBank = useCallback(() => {
    if (!settings.question_bank.url.trim()) {
      setBootstrapError('请先在设置中配置题库 URL。')
      setView('settings')
      return
    }
    setBootstrapError('')
    setView('question_bank')
  }, [settings.question_bank.url])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const isTyping = target?.matches('input, textarea, select, [contenteditable="true"]')
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setView('library')
        setSidebarOpen(true)
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>('input[type="search"]')?.focus())
        return
      }
      if (isTyping) return
      if (event.key === '1') setView('library')
      if (event.key === '2') setView('assistant')
      if (event.key === '3' && settings.ui.show_daily_focus) setView('daily')
      if (event.key === '4') selectQuestionBank()
      if (event.key === '5') setView('formulas')
      if (event.key === ',') setView('settings')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectQuestionBank, settings.ui.show_daily_focus])

  const selectView = (nextView: AppView) => {
    if (nextView === 'question_bank') selectQuestionBank()
    else setView(nextView)
  }

  const openDocument = async (input: ReadDocumentInput, target?: ScrollTarget | null) => {
    setView('library')
    setDocumentLoading(true)
    if (target && (target.heading || target.block_id)) {
      scrollSequence.current += 1
      setScrollTarget({ target, seq: scrollSequence.current })
    } else {
      setScrollTarget(null)
    }
    try {
      setActiveDocument(await backend.readDocument(input))
      if (window.innerWidth < 1024) setSidebarOpen(false)
    } catch (error) {
      setBootstrapError(errorMessage(error))
    } finally {
      setDocumentLoading(false)
    }
  }

  if (!bootstrap) {
    return <div className="grid h-dvh min-h-[520px] place-items-center bg-canvas px-6 text-center text-body"><div><Brand /><p className="mt-6 text-sm text-muted" role="status">{bootstrapError ? `启动失败：${bootstrapError}` : '正在加载本地工作区…'}</p></div></div>
  }

  return (
    <div className="flex h-dvh min-h-[520px] flex-col overflow-hidden bg-canvas text-body">
      <a href="#main-content" className="skip-link">跳到主要内容</a>
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-line bg-panel px-3 sm:px-4"><Brand /><AppNav view={view} questionBankName={settings.question_bank.name} showDailyFocus={settings.ui.show_daily_focus} onChange={selectView} /><div className="hidden w-[190px] justify-end text-[10px] uppercase tracking-[0.14em] text-muted md:flex"><span className="inline-flex items-center gap-1.5"><span className={`size-1.5 rounded-full ${backend.mode === 'tauri' ? 'bg-success' : 'bg-gold'}`} />{backend.mode === 'tauri' ? 'Tauri local' : 'Browser preview'}</span></div></header>
      {bootstrapError && <div className="border-b border-danger/20 bg-danger/5 px-4 py-2 text-center text-xs text-danger" role="alert">{bootstrapError}</div>}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className={`${view === 'library' ? 'flex' : 'hidden'} relative min-h-0 flex-1 overflow-hidden`}>
          {sidebarOpen && <LibrarySidebar backend={backend} repositories={bootstrap.repositories} defaultNotesPath={bootstrap.defaultNotesPath} activeDocument={activeDocument} onRepositoriesChange={(repositories) => setBootstrap((value) => value ? { ...value, repositories } : value)} onOpenDocument={(input, target) => void openDocument(input, target)} onClose={() => setSidebarOpen(false)} />}
          <Reader backend={backend} document={activeDocument} loading={documentLoading} sidebarOpen={sidebarOpen} active={view === 'library'} scrollTarget={scrollTarget} onOpenSidebar={() => setSidebarOpen(true)} />
          {sidebarOpen && <button type="button" aria-label="关闭浮层" className="pointer-events-none absolute inset-0 z-20 hidden bg-ink/20 max-lg:pointer-events-auto max-lg:block" onClick={() => setSidebarOpen(false)} />}
        </div>
        {view === 'assistant' && <AssistantView backend={backend} repositories={bootstrap.repositories} activeDocument={activeDocument} aiConfig={settings.ai} apiKeyConfigured={bootstrap.apiKeyStatus.configured} onOpenDocument={(input, target) => void openDocument(input, target)} onOpenSettings={() => setView('settings')} />}
        {settings.ui.show_daily_focus && view === 'daily' && <DailyView backend={backend} repositories={bootstrap.repositories} aiConfig={settings.ai} apiKeyConfigured={bootstrap.apiKeyStatus.configured} onOpenDocument={(input, target) => void openDocument(input, target)} onOpenSettings={() => setView('settings')} />}
        <QuestionBankView backend={backend} active={view === 'question_bank'} url={settings.question_bank.url.trim()} onError={setBootstrapError} />
        {formulasVisited && <FormulaView backend={backend} repositories={bootstrap.repositories} aiConfig={settings.ai} apiKeyConfigured={bootstrap.apiKeyStatus.configured} active={view === 'formulas'} onOpenDocument={(input, target) => void openDocument(input, target)} onOpenSettings={() => setView('settings')} />}
        {view === 'settings' && <SettingsView backend={backend} initialSettings={settings} apiKeyStatus={bootstrap.apiKeyStatus} defaultNotesPath={bootstrap.defaultNotesPath} onSave={(next) => { setSettings(next); saveSettings(next) }} onApiKeyStatusChange={(apiKeyStatus) => setBootstrap((value) => value ? { ...value, apiKeyStatus } : value)} />}
      </div>
    </div>
  )
}
