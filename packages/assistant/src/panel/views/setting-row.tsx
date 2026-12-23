import type { ReactNode } from 'react'

export function SettingRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b py-2 last:border-0">
      <dt>{label}</dt>
      <dd className="shrink-0 text-muted">{children}</dd>
    </div>
  )
}
