/** Where the selected text is right now. Asked again whenever the page moves. */
export type Anchor = () => { left: number; right: number; top: number; bottom: number }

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

const GAP = 8
const within = (value: number, min: number, max: number) => Math.min(Math.max(min, value), Math.max(min, max))

/**
 * Puts something under the text and in the middle of it. Above when there is more room there, and always inside the
 * window. `wanted` is for what grows later: the height that decides the side. Its style can read the room as `--room`.
 */
export function place(element: HTMLElement, anchor: Anchor, wanted = 0) {
  const { left, right, top, bottom } = anchor()
  const above = bottom + (wanted || element.offsetHeight) + GAP > innerHeight && top > innerHeight - bottom
  if (wanted) {
    const room = (above ? top : innerHeight - bottom) - 2 * GAP
    element.style.setProperty('--room', `${Math.max(room, wanted)}px`)
  }
  const { width, height } = element.getBoundingClientRect()
  const y = above ? top - GAP - height : bottom + GAP
  element.style.top = `${within(y, GAP, innerHeight - height - GAP)}px`
  element.style.left = `${within((left + right - width) / 2, GAP, innerWidth - width - GAP)}px`
}
