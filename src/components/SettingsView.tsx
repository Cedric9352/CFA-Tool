import { Globe2, KeyRound, MonitorCog, Save, ShieldCheck, Sparkles, Trash2, Wifi } from 'lucide-react'
import { useEffect, useState } from 'react'
import { errorMessage } from '../lib/tauri'
import type { AiConnectionTestResult, ApiKeyStatus, Backend, QuestionBankCredentialStatus, StoredSettings } from '../types'

interface SettingsViewProps {
  backend: Backend
  initialSettings: StoredSettings
  apiKeyStatus: ApiKeyStatus
  defaultNotesPath: string
  onSave: (settings: StoredSettings) => void
  onApiKeyStatusChange: (status: ApiKeyStatus) => void
}

export function SettingsView({ backend, initialSettings, apiKeyStatus, defaultNotesPath, onSave, onApiKeyStatusChange }: SettingsViewProps) {
  const [settings, setSettings] = useState(initialSettings)
  const [apiKey, setApiKey] = useState('')
  const [saved, setSaved] = useState(false)
  const [keyBusy, setKeyBusy] = useState(false)
  const [keyMessage, setKeyMessage] = useState('')
  const [connectionBusy, setConnectionBusy] = useState(false)
  const [connectionResult, setConnectionResult] = useState<AiConnectionTestResult | null>(null)
  const [connectionError, setConnectionError] = useState('')
  const [questionBankCredentialStatus, setQuestionBankCredentialStatus] = useState<QuestionBankCredentialStatus | null>(null)
  const [questionBankCredentialBusy, setQuestionBankCredentialBusy] = useState(false)
  const [questionBankCredentialMessage, setQuestionBankCredentialMessage] = useState('')

  useEffect(() => setSettings(initialSettings), [initialSettings])

  useEffect(() => {
    const value = settings.question_bank.url.trim()
    let parsed: URL
    try {
      parsed = new URL(value)
    } catch {
      setQuestionBankCredentialStatus(null)
      return
    }
    if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
      setQuestionBankCredentialStatus(null)
      return
    }

    let active = true
    const timer = window.setTimeout(() => {
      void backend.questionBankCredentialStatus({ url: value }).then((status) => {
        if (active) setQuestionBankCredentialStatus(status)
      }).catch(() => {
        if (active) setQuestionBankCredentialStatus(null)
      })
    }, 200)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [backend, settings.question_bank.url])

  const updateAi = (ai: StoredSettings['ai']) => {
    setSettings((value) => ({ ...value, ai }))
    setSaved(false)
    setConnectionResult(null)
    setConnectionError('')
  }

  const updateUi = (ui: StoredSettings['ui']) => {
    setSettings((value) => ({ ...value, ui }))
    setSaved(false)
    setConnectionResult(null)
    setConnectionError('')
  }

  const updateQuestionBank = (question_bank: StoredSettings['question_bank']) => {
    setSettings((value) => ({ ...value, question_bank }))
    setSaved(false)
    setQuestionBankCredentialMessage('')
  }

  const saveKey = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!apiKey) return
    setKeyBusy(true)
    setKeyMessage('')
    try {
      const status = await backend.saveApiKey({ api_key: apiKey })
      setApiKey('')
      onApiKeyStatusChange(status)
      setKeyMessage('API Key 已交由系统凭据存储保存。')
    } catch (error) {
      setKeyMessage(errorMessage(error))
    } finally {
      setKeyBusy(false)
    }
  }

  const deleteKey = async () => {
    setKeyBusy(true)
    setKeyMessage('')
    try {
      onApiKeyStatusChange(await backend.deleteApiKey())
      setApiKey('')
      setKeyMessage('API Key 已删除。')
      setConnectionResult(null)
    } catch (error) {
      setKeyMessage(errorMessage(error))
    } finally {
      setKeyBusy(false)
    }
  }

  const deleteQuestionBankCredential = async () => {
    const url = settings.question_bank.url.trim()
    if (!url) return
    setQuestionBankCredentialBusy(true)
    setQuestionBankCredentialMessage('')
    try {
      setQuestionBankCredentialStatus(await backend.deleteQuestionBankCredential({ url }))
      setQuestionBankCredentialMessage('题库登录信息已从系统凭据存储中删除。')
    } catch (error) {
      setQuestionBankCredentialMessage(errorMessage(error))
    } finally {
      setQuestionBankCredentialBusy(false)
    }
  }

  const testConnection = async () => {
    setConnectionBusy(true)
    setConnectionResult(null)
    setConnectionError('')
    try {
      setConnectionResult(await backend.testAiConnection({ config: settings.ai }))
    } catch (error) {
      setConnectionError(errorMessage(error))
    } finally {
      setConnectionBusy(false)
    }
  }

  const connectionDisabled = connectionBusy || !apiKeyStatus.configured || !settings.ai.base_url.trim() || !settings.ai.model.trim()

  return (
    <main className="min-h-0 flex-1 overflow-y-auto bg-canvas" id="main-content">
      <div className="mx-auto max-w-4xl px-5 py-10 sm:px-8 sm:py-14">
        <header className="mb-10"><p className="eyebrow">Preferences</p><h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">设置</h1><p className="mt-2 text-sm text-muted">界面偏好保存在浏览器本地；密钥仅通过后端凭据存储管理。</p></header>
        <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); onSave(settings); setSaved(true) }}>
          <SettingsSection icon={MonitorCog} title="外观与阅读" description="调整主题、正文密度和动态效果。">
            <SettingRow label="主题" hint="系统模式随操作系统外观变化。"><select value={settings.ui.theme} onChange={(event) => updateUi({ ...settings.ui, theme: event.target.value as StoredSettings['ui']['theme'] })} className="form-control w-full sm:w-48" aria-label="主题"><option value="light">浅色</option><option value="dark">深色</option><option value="system">跟随系统</option></select></SettingRow>
            <SettingRow label="正文字号" hint="仅影响 Markdown 阅读区域。"><select value={settings.ui.font_size} onChange={(event) => updateUi({ ...settings.ui, font_size: event.target.value as StoredSettings['ui']['font_size'] })} className="form-control w-full sm:w-48" aria-label="正文字号"><option value="compact">紧凑</option><option value="comfortable">舒适</option><option value="large">大号</option></select></SettingRow>
            <SettingRow label="减少动态效果" hint="关闭非必要的过渡和动画。"><Switch checked={settings.ui.reduce_motion} onChange={(reduce_motion) => updateUi({ ...settings.ui, reduce_motion })} label="减少动态效果" /></SettingRow>
            <SettingRow label="启动时打开上次阅读" hint="保留本地启动偏好；恢复具体文档需要后端提供最近阅读记录。"><Switch checked={settings.ui.auto_open_last} onChange={(auto_open_last) => updateUi({ ...settings.ui, auto_open_last })} label="启动时打开上次阅读" /></SettingRow>
            <SettingRow label="显示每日重点" hint="该模块会调用 LLM，生成可能耗时；关闭后隐藏导航入口且不会发起每日重点请求。"><Switch checked={settings.ui.show_daily_focus} onChange={(show_daily_focus) => updateUi({ ...settings.ui, show_daily_focus })} label="显示每日重点" /></SettingRow>
            <SettingRow label="关闭主窗口时" hint="可直接退出应用，或隐藏到系统托盘并通过托盘图标恢复。" inputId="close-behavior"><select id="close-behavior" value={settings.ui.close_behavior} onChange={(event) => updateUi({ ...settings.ui, close_behavior: event.target.value as StoredSettings['ui']['close_behavior'] })} className="form-control w-full sm:w-48" aria-label="关闭主窗口时"><option value="quit">退出应用</option><option value="minimize_to_tray">最小化到托盘</option></select></SettingRow>
          </SettingsSection>
          <SettingsSection icon={Sparkles} title="AI 服务" description="base_url、model 与推理强度保存为本地 UI 配置。">
            <SettingRow label="服务地址" hint="例如 OpenAI 兼容接口的基础地址。" inputId="ai-base-url" controlClass="w-full sm:w-80"><input id="ai-base-url" type="url" required value={settings.ai.base_url} onChange={(event) => updateAi({ ...settings.ai, base_url: event.target.value })} className="form-control w-full" aria-label="AI 服务地址" /></SettingRow>
            <SettingRow label="模型" hint="用于学习助手和每日重点；请求会由内置 CFA 限定提示词约束。" inputId="ai-model" controlClass="w-full sm:w-80"><input id="ai-model" required value={settings.ai.model} onChange={(event) => updateAi({ ...settings.ai, model: event.target.value })} className="form-control w-full" aria-label="AI 模型" /></SettingRow>
            <SettingRow label="推理强度" hint="更高强度可能提高复杂问题质量，也会增加延迟和消耗。" inputId="ai-reasoning-effort" controlClass="flex w-full justify-end sm:w-80"><select id="ai-reasoning-effort" value={settings.ai.reasoning_effort} onChange={(event) => updateAi({ ...settings.ai, reasoning_effort: event.target.value as StoredSettings['ai']['reasoning_effort'] })} className="form-control w-full sm:w-48" aria-label="推理强度"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="xhigh">XHigh</option><option value="max">Max</option></select></SettingRow>
            <SettingRow label="连接测试" hint="使用当前未保存表单配置和后端已保存的 API Key；不会自动保存本地设置。" controlClass="w-full sm:w-80"><div className="flex w-full flex-col items-end" data-testid="connection-test"><button type="button" className="secondary-button w-full sm:w-48" disabled={connectionDisabled} onClick={() => void testConnection()}><Wifi size={14} />{connectionBusy ? '测试中…' : '测试连接'}</button>{connectionResult && <div className="mt-3 w-full rounded-lg border border-success/25 bg-success/5 p-3 text-left text-xs text-body" role="status"><p className="font-semibold text-success">连接成功</p><p className="mt-1">模型：{connectionResult.model}</p><p>延迟：{connectionResult.latency_ms} ms</p><p className="mt-1 break-words text-muted">{connectionResult.detail}</p></div>}{connectionError && <p className="mt-3 w-full rounded-lg border border-danger/25 bg-danger/5 p-3 text-left text-xs text-danger" role="alert">{connectionError}</p>}</div></SettingRow>
          </SettingsSection>
          <SettingsSection icon={Globe2} title="题库" description="配置固定的第三方题库 tab；仅在你主动进入时联网。">
            <SettingRow label="题库名称" hint="用于主导航 tab 和设置中的配置显示。" inputId="question-bank-name" controlClass="w-full sm:w-80"><input id="question-bank-name" value={settings.question_bank.name} onChange={(event) => updateQuestionBank({ ...settings.question_bank, name: event.target.value })} className="form-control w-full" aria-label="题库名称" placeholder="题库" /></SettingRow>
            <SettingRow label="题库 URL" hint="完整的 HTTPS 地址；留空表示不启用。题库 tab 不提供地址栏。" inputId="question-bank-url" controlClass="w-full sm:w-80"><input id="question-bank-url" type="url" value={settings.question_bank.url} onChange={(event) => updateQuestionBank({ ...settings.question_bank, url: event.target.value })} className="form-control w-full" aria-label="题库 URL" placeholder="https://practice.example.com" /></SettingRow>
            <SettingRow label="登录信息" hint="账号和密码仅存入 macOS Keychain / Windows Credential Manager，不写入本地设置、SQLite 或前端状态。" controlClass="w-full sm:w-80"><div className="flex w-full flex-col items-end"><div className="flex w-full items-center justify-between gap-3 rounded-lg border border-line bg-canvas px-3 py-2 text-xs"><span>状态：{questionBankCredentialStatus?.configured ? '已保存' : '未保存'}</span>{questionBankCredentialStatus?.configured && <button type="button" className="secondary-button text-danger" onClick={() => void deleteQuestionBankCredential()} disabled={questionBankCredentialBusy}><Trash2 size={14} />删除登录信息</button>}</div>{questionBankCredentialMessage && <p className="mt-2 w-full text-left text-xs text-muted" role="status">{questionBankCredentialMessage}</p>}</div></SettingRow>
            <div className="py-5 text-xs leading-5 text-muted"><p>首次登录时请手动输入账号和密码；提交登录表单后，CFA Tool 会询问是否保存。以后识别到同一 HTTPS origin 的登录表单时会自动填入，但不会自动点击登录。</p><p className="mt-1">CFA Tool 只观察登录表单的提交以保存或更新凭据，不采集题目和其他页面内容。登录 session 仍由 Windows WebView2 / macOS WKWebView 管理，通常不会随 portable 目录迁移到另一台电脑。</p></div>
          </SettingsSection>
          <SettingsSection icon={ShieldCheck} title="本地工作区" description="管理本地仓库提示；Git 同步在侧栏手动触发。">
            <SettingRow label="建议笔记路径" hint="仅作为添加仓库时的建议值；应用不会自动扫描未添加的目录。"><code className="block max-w-80 break-all rounded-lg bg-canvas p-2 text-[11px] text-muted">{defaultNotesPath || '未发现同级 notes 目录，请手动输入'}</code></SettingRow>
            <SettingRow label="索引与格式" hint="仅索引 UTF-8 .md 文件。Markdown 本地图片可显示，但不作为搜索文本；PDF、DOCX 和网页请先转换为 Markdown。"><p className="max-w-80 text-xs leading-5 text-muted">仅索引 UTF-8 .md；本地图片只用于阅读显示。其他格式需先转 Markdown。</p></SettingRow>
            <SettingRow label="每日目标" hint="仅作为本地界面偏好。" inputId="daily-goal"><div className="flex items-center gap-2"><input id="daily-goal" type="number" min={5} max={480} value={settings.ui.daily_goal} onChange={(event) => updateUi({ ...settings.ui, daily_goal: Number(event.target.value) })} className="form-control w-24" aria-label="每日目标分钟数" /><span className="text-xs text-muted">分钟</span></div></SettingRow>
          </SettingsSection>
          <div className="flex justify-end"><button type="submit" className="primary-button"><Save size={14} />{saved ? '已保存' : '保存本地设置'}</button></div>
        </form>

        <section className="mt-5 overflow-hidden rounded-2xl border border-line bg-panel shadow-soft"><header className="flex gap-3 border-b border-line p-5"><div className="grid size-9 shrink-0 place-items-center rounded-lg bg-canvas text-gold"><KeyRound size={17} /></div><div><h2 className="font-serif text-lg font-semibold text-ink">API Key</h2><p className="mt-0.5 text-xs text-muted">状态：{apiKeyStatus.configured ? '已配置' : '未配置'}。密钥不会保存到 localStorage，也不会被前端回显。</p></div></header><form className="p-5" onSubmit={saveKey}><label className="text-xs font-semibold text-ink" htmlFor="api-key">新 API Key</label><div className="mt-2 flex flex-col gap-2 sm:flex-row"><input id="api-key" type="password" autoComplete="new-password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} className="form-control min-w-0 flex-1" placeholder="输入后仅发送给 save_api_key" disabled={keyBusy} /><button className="primary-button" disabled={!apiKey || keyBusy}>保存密钥</button>{apiKeyStatus.configured && <button type="button" className="secondary-button text-danger" onClick={deleteKey} disabled={keyBusy}><Trash2 size={14} />删除</button>}</div>{keyMessage && <p className="mt-3 text-xs text-muted" role="status">{keyMessage}</p>}</form></section>
      </div>
    </main>
  )
}

function SettingsSection({ icon: Icon, title, description, children }: { icon: typeof MonitorCog; title: string; description: string; children: React.ReactNode }) { return <section className="overflow-hidden rounded-2xl border border-line bg-panel shadow-soft"><header className="flex gap-3 border-b border-line p-5"><div className="grid size-9 shrink-0 place-items-center rounded-lg bg-canvas text-gold"><Icon size={17} /></div><div><h2 className="font-serif text-lg font-semibold text-ink">{title}</h2><p className="mt-0.5 text-xs text-muted">{description}</p></div></header><div className="divide-y divide-line px-5">{children}</div></section> }
function SettingRow({ label, hint, inputId, controlClass, children }: { label: string; hint: string; inputId?: string; controlClass?: string; children: React.ReactNode }) { return <div className="flex flex-col justify-between gap-3 py-5 sm:flex-row sm:items-center"><div className="pr-4">{inputId ? <label htmlFor={inputId} className="text-sm font-medium text-ink">{label}</label> : <p className="text-sm font-medium text-ink">{label}</p>}<p className="mt-1 text-xs leading-5 text-muted">{hint}</p></div><div className={controlClass ?? 'shrink-0'}>{children}</div></div> }
function Switch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) { return <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={`relative h-6 w-11 rounded-full transition-colors ${checked ? 'bg-ink' : 'bg-line'}`}><span className={`absolute top-1 size-4 rounded-full bg-white shadow-sm transition-transform ${checked ? 'left-6' : 'left-1'}`} /></button> }
