/** Where a selected area lies inside a screenshot of the tab. */
export type Rect = { x: number; y: number; width: number; height: number }

/** Measured in the page at the moment of the selection, in CSS pixels. */
export type Viewport = {
  width: number
  height: number
  /** Pinch zoom. The screenshot shows only the visible part, enlarged. */
  visual: { offsetLeft: number; offsetTop: number; scale: number; width: number; height: number }
}

/**
 * The scale comes from the screenshot itself instead of `devicePixelRatio`, so display scaling, browser zoom
 * and rounding are all included.
 */
export function cropArea(rect: Rect, viewport: Viewport, image: { width: number; height: number }): Rect {
  const { visual } = viewport
  const zoomed = visual.scale > 1.001
  const shown = zoomed ? { width: visual.width, height: visual.height } : viewport
  const scaleX = image.width / shown.width
  const scaleY = image.height / shown.height
  const left = zoomed ? rect.x - visual.offsetLeft : rect.x
  const top = zoomed ? rect.y - visual.offsetTop : rect.y
  const x = clamp(Math.round(left * scaleX), 0, image.width - 1)
  const y = clamp(Math.round(top * scaleY), 0, image.height - 1)
  return {
    x,
    y,
    width: clamp(Math.round((left + rect.width) * scaleX) - x, 1, image.width - x),
    height: clamp(Math.round((top + rect.height) * scaleY) - y, 1, image.height - y),
  }
}

export const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high)
