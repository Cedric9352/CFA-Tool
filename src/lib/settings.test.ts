import { defaultSettings, loadSettings } from './settings'

describe('local settings', () => {
  beforeEach(() => localStorage.clear())

  it('defaults reasoning effort to medium and closes by quitting', () => {
    expect(defaultSettings.ai.reasoning_effort).toBe('medium')
    expect(loadSettings().ai.reasoning_effort).toBe('medium')
    expect(defaultSettings.ui.close_behavior).toBe('quit')
    expect(loadSettings().ui.close_behavior).toBe('quit')
    expect(defaultSettings.ui.show_daily_focus).toBe(false)
    expect(loadSettings().ui.show_daily_focus).toBe(false)
    expect(defaultSettings.question_bank).toEqual({ name: '题库', url: '' })
    expect(loadSettings().question_bank).toEqual({ name: '题库', url: '' })
  })

  it('migrates missing reasoning effort while preserving existing values', () => {
    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({
      ui: { daily_goal: 90 },
      ai: { base_url: 'http://example.test/v1', model: 'legacy-model' },
    }))

    expect(loadSettings()).toMatchObject({
      ui: { daily_goal: 90, show_daily_focus: false, close_behavior: 'quit' },
      ai: { base_url: 'http://example.test/v1', model: 'legacy-model', reasoning_effort: 'medium' },
      question_bank: { name: '题库', url: '' },
    })
  })

  it('migrates the legacy default question bank name but preserves custom names', () => {
    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({
      question_bank: { name: '网页题库', url: 'https://practice.example.com' },
    }))
    expect(loadSettings().question_bank).toEqual({ name: '题库', url: 'https://practice.example.com' })

    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({
      question_bank: { name: 'Mock Exams', url: 'https://practice.example.com' },
    }))
    expect(loadSettings().question_bank).toEqual({ name: 'Mock Exams', url: 'https://practice.example.com' })
  })

  it('defends against null and non-object question bank settings', () => {
    for (const question_bank of [null, 'invalid', 42]) {
      localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({ question_bank }))
      expect(loadSettings().question_bank).toEqual({ name: '题库', url: '' })
    }
  })

  it('preserves an explicitly enabled daily focus module', () => {
    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({
      ui: { show_daily_focus: true },
    }))

    expect(loadSettings().ui.show_daily_focus).toBe(true)
  })

  it('falls back invalid reasoning and close behavior values', () => {
    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({
      ui: { close_behavior: 'ask_every_time' },
      ai: { base_url: 'http://custom.test', model: 'custom-model', reasoning_effort: 'extreme' },
    }))

    expect(loadSettings().ui.close_behavior).toBe('quit')
    expect(loadSettings().ai).toEqual({
      base_url: 'http://custom.test',
      model: 'custom-model',
      reasoning_effort: 'medium',
    })
  })
})
