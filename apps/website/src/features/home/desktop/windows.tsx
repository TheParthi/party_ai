/** Ordinary programs behind the bar: a mail with a question in it, and a call. */
import type { ReactNode } from 'react'
import { MicOff } from 'lucide-react'

const QUOTES = [
  ['Quote A', '₹24,000', '8'],
  ['Quote B', '₹31,500', '12'],
  ['Quote C', '₹27,000', '10'],
]

function Window({ title, className, children }: { title: string; className: string; children: ReactNode }) {
  return (
    <div className={`window absolute ${className}`}>
      <div className="window-bar">
        <p>{title}</p>
        <span aria-hidden className="window-buttons">
          <i />
          <i />
          <i />
        </span>
      </div>
      {children}
    </div>
  )
}

export function MailWindow({ className }: { className: string }) {
  return (
    <Window title="Mail" className={className}>
      <div className="paper space-y-3 px-5 pt-5 pb-6 sm:px-7">
        <p className="text-xl font-semibold">Three quotes for the training</p>
        <p>Which of these is the cheapest per seat?</p>
        <table className="w-full text-left tabular-nums">
          <thead>
            <tr className="text-sm text-(--paper-muted)">
              <th className="py-1.5 font-normal">Offer</th>
              <th className="py-1.5 text-right font-normal">Price</th>
              <th className="py-1.5 text-right font-normal">Seats</th>
            </tr>
          </thead>
          <tbody>
            {QUOTES.map((row) => (
              <tr key={row[0]} className="border-t border-(--paper-rule)">
                {row.map((cell, index) => (
                  <td key={cell} className={`py-1.5 ${index ? 'text-right' : ''}`}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Window>
  )
}

export function CallWindow({ speaking, className }: { speaking: boolean; className: string }) {
  return (
    <Window title="Call with Nila" className={className}>
      <div className="mx-1.5 mb-1.5 grid h-[calc(100%-3.125rem)] place-content-center justify-items-center gap-3 rounded-[13px] bg-[#1c1c1c] text-[#e0e0e0]">
        <span className="voice" data-speaking={speaking || undefined}>
          N
        </span>
        <p className="font-medium">Nila</p>
        <p className="flex items-center gap-1.5 text-xs text-[#b8b8b8]">
          <MicOff aria-hidden className="size-3.5" />
          Your microphone is off
        </p>
      </div>
    </Window>
  )
}
