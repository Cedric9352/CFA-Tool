import type { ReasoningEffort, StoredSettings } from '../types'

const STORAGE_KEY = 'cfa-local-study-settings-v1'
const reasoningEfforts: ReasoningEffort[] = ['low', 'medium', 'high', 'xhigh', 'max']

export const defaultSettings: StoredSettings = {
  ui: {
    theme: 'system',
    font_size: 'comfortable',
    reduce_motion: false,
    daily_goal: 45,
    auto_open_last: true,
  },
  ai: {
    base_url: 'http://127.0.0.1:11434/v1',
    model: 'local-model',
    reasoning_effort: 'medium',
  },
}

function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return reasoningEfforts.includes(value as ReasoningEffort)
}

export function loadSettings(): StoredSettings {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return defaultSettings
    const parsed = JSON.parse(stored) as Partial<StoredSettings>
    return {
      ui: { ...defaultSettings.ui, ...parsed.ui },
      ai: {
        ...defaultSettings.ai,
        ...parsed.ai,
        reasoning_effort: isReasoningEffort(parsed.ai?.reasoning_effort) ? parsed.ai.reasoning_effort : 'medium',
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
