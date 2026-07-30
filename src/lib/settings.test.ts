import { defaultSettings, loadSettings } from './settings'

describe('local settings', () => {
  beforeEach(() => localStorage.clear())

  it('defaults reasoning effort to medium', () => {
    expect(defaultSettings.ai.reasoning_effort).toBe('medium')
    expect(loadSettings().ai.reasoning_effort).toBe('medium')
  })

  it('migrates missing reasoning effort while preserving existing values', () => {
    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({
      ui: { daily_goal: 90 },
      ai: { base_url: 'http://example.test/v1', model: 'legacy-model' },
    }))

    expect(loadSettings()).toMatchObject({
      ui: { daily_goal: 90 },
      ai: { base_url: 'http://example.test/v1', model: 'legacy-model', reasoning_effort: 'medium' },
    })
  })

  it('falls back only an invalid reasoning effort', () => {
    localStorage.setItem('cfa-local-study-settings-v1', JSON.stringify({
      ai: { base_url: 'http://custom.test', model: 'custom-model', reasoning_effort: 'extreme' },
    }))

    expect(loadSettings().ai).toEqual({
      base_url: 'http://custom.test',
      model: 'custom-model',
      reasoning_effort: 'medium',
    })
  })
})
