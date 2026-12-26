/** Alt+Shift+X: the page is dimmed, and what the visitor drags over is taken as a picture. */
import { useRef, useState, type PointerEvent, type RefObject } from 'react'

type Rect = { left: number; top: number; width: number; height: number }
type CaptureProps = { target: RefObject<HTMLElement | null>; onTake: () => void; onCancel: () => void }

/** Less than this is a click, not a drag. */
const CLICK = 6
/** The part of the chart that has to be in the picture. */
const ENOUGH = 0.35

export function Capture({ target, onTake, onCancel }: CaptureProps) {
  const from = useRef<{ x: number; y: number } | null>(null)
  const [rect, setRect] = useState<Rect | null>(null)
  const [missed, setMissed] = useState(false)

  const place = (event: PointerEvent<HTMLElement>) => {
    const { left, top } = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - left, y: event.clientY - top }
  }

  function finish(event: PointerEvent<HTMLElement>) {
    if (!from.current) return
    from.current = null
    const chart = target.current!.getBoundingClientRect()
    const layer = event.currentTarget.getBoundingClientRect()
    const drawn = rect && (rect.width > CLICK || rect.height > CLICK) ? rect : null
    setRect(null)
    const hit = drawn
      ? overlap({ ...drawn, left: drawn.left + layer.left, top: drawn.top + layer.top }, chart) >= ENOUGH
      : inside(event, chart)
    if (hit) onTake()
    else setMissed(true)
  }

  return (
    <div
      className="absolute inset-0 z-20 cursor-crosshair touch-none bg-overlay/60 select-none"
      onPointerDown={(event) => {
        if ((event.target as Element).closest('button')) return
        event.currentTarget.setPointerCapture(event.pointerId)
        from.current = place(event)
        setRect(null)
        setMissed(false)
      }}
      onPointerMove={(event) => {
        if (!from.current) return
        const [a, b] = [from.current, place(event)]
        setRect({
          left: Math.min(a.x, b.x),
          top: Math.min(a.y, b.y),
          width: Math.abs(a.x - b.x),
          height: Math.abs(a.y - b.y),
        })
      }}
      onPointerUp={finish}
      onPointerCancel={() => ((from.current = null), setRect(null))}
    >
      <div className="offer sticky top-3 mx-auto mt-3 w-max max-w-[calc(100%-1.5rem)] flex-wrap gap-x-3 pl-3.5">
        <p role="status" className="py-1.5 text-sm">
          {missed
            ? 'There is no question in that part. Drag over the chart.'
            : 'Drag over the chart. The answer comes when you let go.'}
        </p>
        <span className="flex">
          <button type="button" autoFocus onClick={onTake}>
            Take all of it
          </button>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </span>
      </div>
      {rect && <div aria-hidden className="absolute border-2 border-signal bg-signal/20" style={rect} />}
    </div>
  )
}

function overlap(drawn: Rect, chart: DOMRect) {
  const width = Math.min(drawn.left + drawn.width, chart.right) - Math.max(drawn.left, chart.left)
  const height = Math.min(drawn.top + drawn.height, chart.bottom) - Math.max(drawn.top, chart.top)
  return (Math.max(0, width) * Math.max(0, height)) / (chart.width * chart.height)
}

const inside = ({ clientX, clientY }: PointerEvent, { left, right, top, bottom }: DOMRect) =>
  clientX >= left && clientX <= right && clientY >= top && clientY <= bottom
