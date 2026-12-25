export type Edges = { left: number; right: number; top: number; bottom: number }
/** Where the selected text is right now. Asked again whenever the page moves. */
export type Anchor = () => Edges

export function anchorOf(selection: Selection | null, field: Element | null): Anchor {
  if (selection && !selection.isCollapsed && selection.rangeCount) {
    const range = selection.getRangeAt(0).cloneRange()
    let last = range.getBoundingClientRect()
    return () => {
      const now = range.getBoundingClientRect()
      // The page may have replaced the text meanwhile. The last known place is better than a corner.
      if (now.width || now.height) last = now
      return last
    }
  }
  if (field) return () => field.getBoundingClientRect()
  const middle = innerWidth / 2
  return () => ({ left: middle, right: middle, top: 0, bottom: innerHeight / 5 })
}

export const GAP = 8
/** With less than this, reading by scrolling is no pleasure any more. */
export const LEAST_HEIGHT = 180
const LEAST_WIDTH = 440
type Size = { width: number; height: number }
export type Side = 'below' | 'above' | 'right' | 'left' | 'over'

const within = (value: number, min: number, max: number) => Math.min(Math.max(min, value), Math.max(min, max))

/**
 * The side of the text that something goes to, and the room there. Under the text if it fits, else above it, else beside
 * it. What `grows` can also live with less than `size`, and scrolls then. Only text that fills the window is covered.
 */
export function chooseSide(text: Edges, size: Size, view: Size, grows: boolean): { side: Side; room: Size } {
  const least = grows ? { width: Math.min(size.width, LEAST_WIDTH), height: LEAST_HEIGHT } : size
  const across = view.width - 2 * GAP
  const below = view.height - within(text.bottom, 0, view.height) - 2 * GAP
  const above = within(text.top, 0, view.height) - 2 * GAP
  const right = view.width - text.right - 2 * GAP
  const left = text.left - 2 * GAP
  if (below >= size.height) return { side: 'below', room: { width: across, height: below } }
  if (above >= size.height) return { side: 'above', room: { width: across, height: above } }
  const height = view.height - 2 * GAP
  if (right >= least.width) return { side: 'right', room: { width: right, height } }
  if (left >= least.width) return { side: 'left', room: { width: left, height } }
  const most = Math.max(below, above)
  if (most >= least.height) return { side: below >= above ? 'below' : 'above', room: { width: across, height: most } }
  return { side: 'over', room: { width: across, height: Math.min(size.height, height) } }
}

/** The window without the scroll bars of the page. */
function view(): Size {
  const { clientWidth, clientHeight } = document.scrollingElement ?? document.documentElement
  return { width: clientWidth || innerWidth, height: clientHeight || innerHeight }
}

/**
 * Puts something next to the text, in line with it, and always inside the window. `wanted` is for what grows later: the
 * height that decides the side. Its style can read the room there as `--room` and `--across`.
 */
export function place(element: HTMLElement, anchor: Anchor, wanted = 0) {
  const text = anchor()
  const seen = view()
  element.style.removeProperty('--across')
  const { side, room } = chooseSide(text, { width: element.offsetWidth, height: wanted || element.offsetHeight }, seen, wanted > 0)
  if (wanted) {
    element.style.setProperty('--room', `${room.height}px`)
    element.style.setProperty('--across', `${room.width}px`)
  }
  const { offsetWidth: width, offsetHeight: height } = element
  // Where nothing is selected, the anchor is a point, and the box stands in the middle of it.
  const x = side === 'right' ? text.right + GAP : side === 'left' ? text.left - GAP - width : text.left === text.right ? text.left - width / 2 : text.left
  const y = side === 'above' ? text.top - GAP - height : side === 'below' || side === 'over' ? text.bottom + GAP : text.top
  element.style.left = `${within(x, GAP, seen.width - width - GAP)}px`
  element.style.top = `${within(y, GAP, seen.height - height - GAP)}px`
}
