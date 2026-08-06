import { Globe2, KeyRound } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage } from '../lib/tauri'
import type { Backend, QuestionBankBounds, QuestionBankCredentialStatus } from '../types'

interface QuestionBankViewProps {
  backend: Backend
  active: boolean
  url: string
  onError: (message: string) => void
}

function boundsFromElement(element: HTMLElement): QuestionBankBounds | null {
  const { x, y, width, height } = element.getBoundingClientRect()
  const values = [x, y, width, height]
  if (values.some((value) => !Number.isFinite(value)) || x < 0 || y < 0 || width <= 0 || height <= 0 || values.some((value) => value > 100_000)) return null
  return { x, y, width, height }
}

export function QuestionBankView({ backend, active, url, onError }: QuestionBankViewProps) {
  const containerRef = useRef<HTMLElement>(null)
  const activeRef = useRef(active)
  const urlRef = useRef(url)
  const operationRef = useRef(Promise.resolve())
  const lastUrlRef = useRef<string | null>(null)
  const mountedRef = useRef(false)
  const credentialPromptOpenRef = useRef(false)
  const [credentialStatus, setCredentialStatus] = useState<QuestionBankCredentialStatus | null>(null)
  const [credentialDialog, setCredentialDialog] = useState<QuestionBankCredentialStatus['prompt']>('none')
  const [credentialBusy, setCredentialBusy] = useState(false)

  activeRef.current = active
  urlRef.current = url

  const enqueue = useCallback((operation: () => Promise<void>) => {
    operationRef.current = operationRef.current.then(operation, operation).catch((error) => onError(errorMessage(error)))
    return operationRef.current
  }, [onError])

  const refreshCredentialStatus = useCallback(async () => {
    const currentUrl = urlRef.current.trim()
    if (backend.mode !== 'tauri' || !currentUrl) return
    try {
      setCredentialStatus(await backend.questionBankCredentialStatus({ url: currentUrl }))
    } catch (error) {
      onError(errorMessage(error))
    }
  }, [backend, onError])

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true
      lastUrlRef.current = url
      return
    }
    if (lastUrlRef.current === url) return
    lastUrlRef.current = url
    setCredentialStatus(null)
    setCredentialDialog('none')
    setCredentialBusy(false)
    credentialPromptOpenRef.current = false
    void enqueue(() => backend.closeQuestionBank())
  }, [backend, enqueue, url])

  useEffect(() => {
    if (!active || backend.mode !== 'tauri' || !url.trim()) return
    void refreshCredentialStatus()
    const timer = window.setInterval(() => void refreshCredentialStatus(), 750)
    return () => window.clearInterval(timer)
  }, [active, backend.mode, refreshCredentialStatus, url])

  useEffect(() => {
    const prompt = credentialStatus?.prompt ?? 'none'
    const currentUrl = url.trim()
    if (!active || backend.mode !== 'tauri' || prompt === 'none' || credentialPromptOpenRef.current) return

    credentialPromptOpenRef.current = true
    const stale = () => {
      if (activeRef.current && urlRef.current.trim() === currentUrl) return false
      credentialPromptOpenRef.current = false
      return true
    }

    void enqueue(async () => {
      try {
        if (stale()) return
        await backend.hideQuestionBank()
        if (stale()) return
        setCredentialDialog(prompt)
      } catch (error) {
        credentialPromptOpenRef.current = false
        throw error
      }
    })
  }, [active, backend, credentialStatus?.prompt, enqueue, url])

  const resolveCredentialDialog = useCallback((accepted: boolean) => {
    const prompt = credentialDialog
    const currentUrl = urlRef.current.trim()
    if (prompt === 'none' || credentialBusy || !currentUrl) return

    setCredentialBusy(true)
    void enqueue(async () => {
      try {
        setCredentialStatus(accepted
          ? await backend.saveQuestionBankCredential()
          : await backend.dismissQuestionBankCredential())
        setCredentialDialog('none')
        credentialPromptOpenRef.current = false
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

        if (!activeRef.current || urlRef.current.trim() !== currentUrl) return
        const bounds = containerRef.current ? boundsFromElement(containerRef.current) : null
        if (bounds) await backend.showQuestionBank({ url: currentUrl, bounds })
      } finally {
        setCredentialBusy(false)
      }
    })
  }, [backend, credentialBusy, credentialDialog, enqueue])

  useEffect(() => {
    const container = containerRef.current
    if (backend.mode !== 'tauri' || !container) return

    let frame = 0
    let disposed = false

    const sync = () => {
      frame = 0
      if (disposed || !activeRef.current) return
      const currentUrl = urlRef.current.trim()
      const bounds = boundsFromElement(container)
      if (!currentUrl || !bounds) return
      void enqueue(async () => {
        if (!activeRef.current || urlRef.current.trim() !== currentUrl) return
        await backend.showQuestionBank({ url: currentUrl, bounds })
        if (!activeRef.current || urlRef.current.trim() !== currentUrl) await backend.hideQuestionBank()
      })
    }

    const scheduleSync = () => {
      if (frame) cancelAnimationFrame(frame)
      frame = requestAnimationFrame(sync)
    }

    const observer = new ResizeObserver(() => {
      if (!activeRef.current) return
      if (frame) cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = 0
        if (disposed || !activeRef.current) return
        const bounds = boundsFromElement(container)
        if (bounds) void enqueue(() => backend.setQuestionBankBounds({ bounds }))
      })
    })
    observer.observe(container)

    if (active) scheduleSync()
    else void enqueue(() => backend.hideQuestionBank())

    return () => {
      disposed = true
      observer.disconnect()
      if (frame) cancelAnimationFrame(frame)
    }
  }, [active, backend, enqueue])

  const isSavePrompt = credentialDialog === 'save'

  return (
    <main ref={containerRef} className={`${active ? 'flex' : 'hidden'} relative min-h-0 flex-1 bg-canvas`} id={active ? 'main-content' : undefined} aria-label="题库">
      {backend.mode === 'browser-preview' && (
        <div className="grid min-h-full w-full place-items-center px-6 text-center">
          <div className="max-w-md rounded-2xl border border-line bg-panel p-8 shadow-soft">
            <Globe2 className="mx-auto text-gold" size={28} aria-hidden="true" />
            <h1 className="mt-4 font-serif text-2xl font-semibold text-ink">题库</h1>
            <p className="mt-3 text-sm leading-6 text-muted">浏览器预览不会加载第三方页面。桌面应用会在此 tab 内显示系统 WebView，并在离开 tab 时隐藏且保留页面状态。</p>
          </div>
        </div>
      )}
      {backend.mode === 'tauri' && credentialDialog !== 'none' && (
        <div className="absolute inset-0 z-30 grid place-items-center bg-canvas/90 px-6 backdrop-blur-sm">
          <section role="dialog" aria-modal="true" aria-labelledby="question-bank-credential-title" aria-describedby="question-bank-credential-description" className="w-full max-w-md rounded-2xl border border-line bg-panel p-6 shadow-soft">
            <div className="flex gap-4">
              <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-canvas text-gold"><KeyRound size={20} aria-hidden="true" /></div>
              <div className="min-w-0">
                <p className="eyebrow">题库登录</p>
                <h2 id="question-bank-credential-title" className="mt-2 font-serif text-2xl font-semibold tracking-tight text-ink">{isSavePrompt ? '保存题库登录信息？' : '更新题库登录信息？'}</h2>
                <p id="question-bank-credential-description" className="mt-3 text-sm leading-6 text-body">
                  {isSavePrompt
                    ? '检测到刚提交的题库账号。保存后，后续登录页会自动填入账号和密码，但不会自动提交。'
                    : '检测到题库账号或密码发生变化。可以更新系统凭据存储中已保存的登录信息。'}
                </p>
                <p className="mt-2 text-xs leading-5 text-muted">凭据仅保存到当前系统的安全凭据存储；CFA Tool 不会将密码发送到 AI 服务或其他服务器。</p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" className="secondary-button" disabled={credentialBusy} onClick={() => resolveCredentialDialog(false)}>{isSavePrompt ? '不保存' : '不更新'}</button>
              <button type="button" className="primary-button min-w-24" disabled={credentialBusy} autoFocus onClick={() => resolveCredentialDialog(true)}>{credentialBusy ? '处理中…' : isSavePrompt ? '保存' : '更新'}</button>
            </div>
          </section>
        </div>
      )}
    </main>
  )
}
