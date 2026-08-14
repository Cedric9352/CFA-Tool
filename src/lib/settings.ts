import type { CloseBehavior, ReasoningEffort, StoredSettings } from '../types'

const STORAGE_KEY = 'cfa-local-study-settings-v1'
const reasoningEfforts: ReasoningEffort[] = ['low', 'medium', 'high', 'xhigh', 'max']
const closeBehaviors: CloseBehavior[] = ['quit', 'minimize_to_tray']

export const defaultSettings: StoredSettings = {
  ui: {
    theme: 'system',
    font_size: 'comfortable',
    reduce_motion: false,
    daily_goal: 45,
    auto_open_last: true,
    show_daily_focus: false,
    close_behavior: 'quit',
  },
  ai: {
    base_url: 'http://127.0.0.1:11434/v1',
    model: 'local-model',
    reasoning_effort: 'medium',
  },
  question_bank: {
    name: '题库',
    url: '',
  },
}

function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return reasoningEfforts.includes(value as ReasoningEffort)
}

function isCloseBehavior(value: unknown): value is CloseBehavior {
  return closeBehaviors.includes(value as CloseBehavior)
}

export function loadSettings(): StoredSettings {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return defaultSettings
    const parsed: unknown = JSON.parse(stored)
    if (typeof parsed !== 'object' || parsed === null) return defaultSettings
    const storedSettings = parsed as Partial<StoredSettings>
    const storedQuestionBank = typeof storedSettings.question_bank === 'object' && storedSettings.question_bank !== null
      ? storedSettings.question_bank as Partial<StoredSettings['question_bank']>
      : {}
    const storedQuestionBankName = typeof storedQuestionBank.name === 'string' ? storedQuestionBank.name : defaultSettings.question_bank.name
    return {
      ui: {
        ...defaultSettings.ui,
        ...storedSettings.ui,
        show_daily_focus: storedSettings.ui?.show_daily_focus === true,
        close_behavior: isCloseBehavior(storedSettings.ui?.close_behavior) ? storedSettings.ui.close_behavior : 'quit',
      },
      ai: {
        ...defaultSettings.ai,
        ...storedSettings.ai,
        reasoning_effort: isReasoningEffort(storedSettings.ai?.reasoning_effort) ? storedSettings.ai.reasoning_effort : 'medium',
      },
      question_bank: {
        name: storedQuestionBankName === '网页题库' ? '题库' : storedQuestionBankName,
        url: typeof storedQuestionBank.url === 'string' ? storedQuestionBank.url : '',
      },
    }
  } catch {
    return defaultSettings
  }
}

export function saveSettings(settings: StoredSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  applySettings(settings)
}

export function applySettings(settings: StoredSettings): void {
  document.documentElement.dataset.theme = settings.ui.theme
  document.documentElement.dataset.fontSize = settings.ui.font_size
  document.documentElement.classList.toggle('reduce-motion', settings.ui.reduce_motion)
}
