import { BookOpen, CalendarDays, Globe2, MessageSquareText, Settings, Sigma } from 'lucide-react'
import type { AppView } from '../types'

interface AppNavProps {
  view: AppView
  questionBankName: string
  showDailyFocus: boolean
  onChange: (view: AppView) => void
}

const items = [
  { id: 'library' as const, label: '知识库', icon: BookOpen, shortcut: '1' },
  { id: 'formulas' as const, label: '考点速查', icon: Sigma, shortcut: '5' },
  { id: 'assistant' as const, label: '学习助手', icon: MessageSquareText, shortcut: '2' },
  { id: 'daily' as const, label: '每日重点', icon: CalendarDays, shortcut: '3' },
  { id: 'question_bank' as const, label: '题库', icon: Globe2, shortcut: '4' },
  { id: 'settings' as const, label: '设置', icon: Settings, shortcut: ',' },
]

export function AppNav({ view, questionBankName, showDailyFocus, onChange }: AppNavProps) {
  return (
    <nav aria-label="主导航" className="flex items-center gap-1.5">
      {items.filter(({ id }) => id !== 'daily' || showDailyFocus).map(({ id, label: defaultLabel, icon: Icon, shortcut }) => {
        const label = id === 'question_bank' ? questionBankName.trim() || defaultLabel : defaultLabel
        return (
          <button key={id} type="button" onClick={() => onChange(id)} aria-current={view === id ? 'page' : undefined} className={`nav-button ${view === id ? 'nav-button-active' : ''}`} title={`${label} (${shortcut})`}>
            <Icon size={16} aria-hidden="true" />
            <span className="hidden sm:inline">{label}</span>
          </button>
        )
      })}
    </nav>
  )
}
