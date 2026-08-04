import { defaultSettings, loadSettings } from './settings'

describe('local settings', () => {
  beforeEach(() => localStorage.clear())

  it('defaults reasoning effort to medium and closes by quitting', () => {
    expect(defaultSettings.ai.reasoning_effort).toBe('medium')
    expect(loadSettings().ai.reasoning_effort).toBe('medium')
    expect(defaultSettings.ui.close_behavior).toBe('quit')
    expect(loadSettings().ui.close_behavior).toBe('quit')
  })

  it('migrates missing reasoning effort while preserving existing values', () => {
    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({
      ui: { daily_goal: 90 },
      ai: { base_url: 'http://example.test/v1', model: 'legacy-model' },
    }))

    expect(loadSettings()).toMatchObject({
      ui: { daily_goal: 90, close_behavior: 'quit' },
      ai: { base_url: 'http://example.test/v1', model: 'legacy-model', reasoning_effort: 'medium' },
    })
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
