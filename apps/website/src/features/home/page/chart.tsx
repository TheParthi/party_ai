import { Keys } from '@/components/keys'
import { CHART, PASSAGES } from './content'

const TOP = 900
const label = `Bar chart of rain in millimetres: ${CHART.map(({ month, rain }) => `${month} ${rain}`).join(', ')}`

/** An ordinary picture on the page. Party reads it as a picture, not as text. */
export function Chart({ chosen, onTake, onDraw }: { chosen: boolean; onTake: () => void; onDraw: () => void }) {
  return (
    <figure
      className={`rounded-sm outline-2 outline-offset-6 ${chosen ? 'outline-(--selection)' : 'outline-transparent'}`}
    >
      <figcaption className="mb-3 flex flex-wrap items-center justify-between gap-x-4">
        <span className="text-lg leading-snug font-semibold sm:text-xl">{PASSAGES.chart}</span>
        <span className="flex flex-wrap gap-x-4">
          <button type="button" onClick={onTake} className="paper-button">
            <Keys keys="Alt+X" className="text-sm pointer-coarse:hidden" />
            Take a picture of the page
          </button>
          <button type="button" onClick={onDraw} className="paper-button">
            <Keys keys="Alt+Shift+X" className="text-sm pointer-coarse:hidden" />
            Only a part
          </button>
        </span>
      </figcaption>
      <div
        role="img"
        aria-label={label}
        className="flex h-40 items-end gap-[5%] border-b border-(--paper-ink) px-[2%] font-sans text-xs"
      >
        {CHART.map(({ month, rain }) => (
          <div key={month} className="flex h-full flex-1 flex-col items-center justify-end">
            <span className="tabular-nums">{rain}</span>
            <div className="w-full bg-[#4a4a4a]" style={{ height: `${(rain / TOP) * 100}%` }} />
          </div>
        ))}
      </div>
      <div aria-hidden className="flex gap-[5%] px-[2%] pt-1 font-sans text-xs">
        {CHART.map(({ month }) => (
          <span key={month} className="flex-1 text-center">
            {month}
          </span>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-(--paper-muted)">
        Rain in a town on the coast, in millimetres. Example figures.
      </p>
    </figure>
  )
}
