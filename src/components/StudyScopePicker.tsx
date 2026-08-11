import { Check, ChevronDown, Database, Layers3 } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import type { Repository } from '../types'

interface StudyScopePickerProps {
  repositories: Repository[]
  repositoryId: number | null
  repositoryLabel: string
  onRepositoryChange: (repositoryId: number) => void
  scopes: string[]
  scope: string | null
  scopeLabel: string
  scopesLoading: boolean
  onScopeChange: (scope: string) => void
}

interface ScopeOption<T extends string | number> {
  value: T
  label: string
}

interface ScopeSelectProps<T extends string | number> {
  name: 'repository' | 'scope'
  label: string
  eyebrow: string
  icon: ReactNode
  options: ScopeOption<T>[]
  value: T | null
  disabled?: boolean
  divided?: boolean
  open: boolean
  onOpenChange: (name: 'repository' | 'scope' | null) => void
  onChange: (value: T) => void
}

export function StudyScopePicker({ repositories, repositoryId, repositoryLabel, onRepositoryChange, scopes, scope, scopeLabel, scopesLoading, onScopeChange }: StudyScopePickerProps) {
  const [openSelect, setOpenSelect] = useState<'repository' | 'scope' | null>(null)

  return (
    <fieldset className="grid w-full gap-2 rounded-2xl border border-line bg-panel p-2 shadow-soft sm:w-auto sm:min-w-[30rem] sm:grid-cols-2" aria-label="学习范围">
      <legend className="sr-only">学习范围</legend>
      <ScopeSelect name="repository" label={repositoryLabel} eyebrow="知识库" icon={<Database size={15} />} options={repositories.map((repository) => ({ value: repository.id, label: repository.name }))} value={repositoryId} open={openSelect === 'repository'} onOpenChange={setOpenSelect} onChange={onRepositoryChange} />
      <ScopeSelect name="scope" label={scopeLabel} eyebrow="CFA Level" icon={<Layers3 size={15} />} options={scopes.map((item) => ({ value: item, label: item }))} value={scope} disabled={scopesLoading || !scopes.length} divided open={openSelect === 'scope'} onOpenChange={setOpenSelect} onChange={onScopeChange} />
    </fieldset>
  )
}

function ScopeSelect<T extends string | number>({ name, label, eyebrow, icon, options, value, disabled = false, divided = false, open, onOpenChange, onChange }: ScopeSelectProps<T>) {
  const listboxId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value))
  const selectedLabel = options.find((option) => option.value === value)?.label ?? (disabled ? '暂无可选项' : '请选择')

  useEffect(() => {
    if (!open) return
    optionRefs.current[selectedIndex]?.focus()
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onOpenChange(null)
    }
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onOpenChange(null)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onEscape)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onEscape)
    }
  }, [onOpenChange, open, selectedIndex])

  const openWithKeyboard = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
    event.preventDefault()
    onOpenChange(name)
  }

  const selectOption = (option: ScopeOption<T>) => {
    onChange(option.value)
    onOpenChange(null)
    triggerRef.current?.focus()
  }

  const moveOptionFocus = (event: KeyboardEvent<HTMLButtonElement>, index: number, option: ScopeOption<T>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      selectOption(option)
      return
    }
    let nextIndex = index
    if (event.key === 'ArrowDown') nextIndex = (index + 1) % options.length
    else if (event.key === 'ArrowUp') nextIndex = (index - 1 + options.length) % options.length
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = options.length - 1
    else return
    event.preventDefault()
    optionRefs.current[nextIndex]?.focus()
  }

  return (
    <div ref={rootRef} className={`relative min-w-0 ${divided ? 'border-t border-line pt-2 sm:border-l sm:border-t-0 sm:pl-2 sm:pt-0' : ''}`}>
      <button ref={triggerRef} type="button" className="group grid w-full min-w-0 grid-cols-[2rem_minmax(0,1fr)_1rem] items-center gap-2 rounded-xl px-2 py-1.5 text-left transition hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-55" aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listboxId : undefined} disabled={disabled} onClick={() => onOpenChange(open ? null : name)} onKeyDown={openWithKeyboard}>
        <span className={`grid size-8 place-items-center rounded-lg transition ${open ? 'bg-ink text-gold' : 'bg-canvas text-muted group-hover:text-ink'}`}>{icon}</span>
        <span className="min-w-0"><span className="block text-[9px] font-semibold uppercase tracking-[0.16em] text-muted">{eyebrow}</span><span className="mt-0.5 block truncate text-sm font-semibold text-ink">{selectedLabel}</span></span>
        <ChevronDown size={15} className={`text-muted transition-transform duration-150 ${open ? 'rotate-180 text-gold' : 'group-hover:text-ink'}`} />
      </button>
      {open && <div id={listboxId} role="listbox" aria-label={label} className="absolute inset-x-0 top-[calc(100%+0.4rem)] z-50 grid max-h-64 gap-1 overflow-y-auto rounded-xl border border-line bg-panel p-1.5 shadow-[0_18px_48px_rgba(32,36,33,0.16)]">
        {options.map((option, index) => {
          const selected = option.value === value
          return <button key={option.value} ref={(element) => { optionRefs.current[index] = element }} type="button" role="option" aria-selected={selected} className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition ${selected ? 'bg-gold/10 font-semibold text-ink' : 'text-body hover:bg-canvas hover:text-ink'}`} onClick={() => selectOption(option)} onKeyDown={(event) => moveOptionFocus(event, index, option)}><span className="truncate">{option.label}</span><Check size={14} className={selected ? 'shrink-0 text-gold' : 'invisible shrink-0'} /></button>
        })}
      </div>}
    </div>
  )
}
