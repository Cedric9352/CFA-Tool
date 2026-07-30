import { LibraryBig } from 'lucide-react'

export function Brand() {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-ink text-gold shadow-sm" aria-hidden="true">
        <LibraryBig size={19} strokeWidth={1.7} />
      </div>
      <div className="min-w-0">
        <p className="truncate font-serif text-[15px] font-semibold tracking-tight text-ink">CFA Local Study</p>
        <p className="truncate text-[10px] font-medium uppercase tracking-[0.18em] text-muted">Private workspace</p>
      </div>
    </div>
  )
}
