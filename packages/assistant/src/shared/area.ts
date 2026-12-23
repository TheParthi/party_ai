/** Lets the user draw, adjust and confirm an area. The extension puts it over a page, the Windows application over a screen. */
import { clamp, type Rect } from './geometry'
import { button, createLayer } from './layer'

const MIN_SIZE = 8
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
type Handle = (typeof HANDLES)[number]
type Drag = { kind: 'draw' | 'move' | Handle; startX: number; startY: number; from: Rect }

const CSS = `
  .cover { position: fixed; inset: 0; cursor: crosshair; touch-action: none; background: rgb(0 0 0 / .45); outline: none; }
  .cover.chosen { background: transparent; }
  .area { position: fixed; cursor: move; border: 2px solid #ffbe1a; box-shadow: 0 0 0 1px #1c1c1b, 0 0 0 200vmax rgb(0 0 0 / .45); }
  .area i { position: absolute; width: 12px; height: 12px; margin: -7px; background: #ffbe1a; border: 1px solid #1c1c1b; }
  .area i::after { content: ''; position: absolute; inset: -8px; }
  .nw, .n, .ne { top: 0 } .sw, .s, .se { top: 100% } .w, .e { top: 50% }
  .nw, .w, .sw { left: 0 } .n, .s { left: 50% } .ne, .e, .se { left: 100% }
  .nw, .se { cursor: nwse-resize } .ne, .sw { cursor: nesw-resize } .n, .s { cursor: ns-resize } .e, .w { cursor: ew-resize }
  .offered { position: fixed; border: 2px solid #ffbe1a; background: rgb(255 190 26 / .16); pointer-events: none; }
  .bar, .hint { position: fixed; }
  .hint { top: 16px; left: 50%; transform: translateX(-50%); padding: 8px 14px; pointer-events: none; max-width: calc(100vw - 32px); }
  .size { padding: 0 8px; font-variant-numeric: tabular-nums; }
  [hidden] { display: none !important; }`

type Options = {
  hint: string
  onCancel: () => void
  onConfirm: (rect: Rect) => void
  /** Letting go of the mouse confirms what was drawn, without a button. */
  confirmOnRelease?: boolean
}

/**
 * `remove` takes the picker away without calling either. `offer` names areas, from front to back, that can be chosen with one click
 * or, without a mouse, with W.
 */
export function pickArea({ hint: words, onCancel, onConfirm, confirmOnRelease = false }: Options) {
  const { host, root } = createLayer(CSS)
  const cover = document.createElement('div')
  cover.className = 'cover'
  cover.tabIndex = -1
  cover.setAttribute('role', 'application')
  cover.setAttribute('aria-label', 'Choose the area to capture')
  const hint = document.createElement('div')
  hint.className = 'hint bar'
  hint.setAttribute('role', 'status')
  hint.textContent = words
  const area = document.createElement('div')
  area.className = 'area'
  area.hidden = true
  for (const name of HANDLES) {
    const handle = document.createElement('i')
    handle.className = name
    handle.dataset.handle = name
    area.append(handle)
  }
  const offered = document.createElement('div')
  offered.className = 'offered'
  offered.hidden = true
  const bar = document.createElement('div')
  bar.className = 'bar'
  bar.hidden = true
  const size = document.createElement('span')
  size.className = 'size'
  bar.append(size, button('Cancel', { onClick: cancel }), button('Use this area', { className: 'main', onClick: confirm }))
  cover.append(offered, area, hint, bar)
  root.append(cover)

  let rect: Rect = { x: 0, y: 0, width: 0, height: 0 }
  let drag: Drag | null = null
  let done = false
  let offers: Rect[] = []
  let turn = -1
  const offerAt = (x: number, y: number) => offers.find((one) => x >= one.x && y >= one.y && x < one.x + one.width && y < one.y + one.height)
  function show(offer: Rect | undefined) {
    offered.hidden = !offer
    if (offer) offered.style.cssText = `left:${offer.x}px;top:${offer.y}px;width:${offer.width}px;height:${offer.height}px`
  }

  function draw() {
    const chosen = rect.width >= MIN_SIZE && rect.height >= MIN_SIZE
    cover.classList.toggle('chosen', chosen)
    area.hidden = !chosen
    hint.hidden = chosen
    bar.hidden = !chosen || drag !== null
    if (!chosen) return
    // The outline lies outside the area, so what is inside it is exactly what is captured.
    area.style.cssText = `left:${rect.x - 2}px;top:${rect.y - 2}px;width:${rect.width + 4}px;height:${rect.height + 4}px`
    size.textContent = `${Math.round(rect.width)} × ${Math.round(rect.height)}`
    if (bar.hidden) return
    const { width, height } = bar.getBoundingClientRect()
    const below = rect.y + rect.height + 10
    const top = below + height <= window.innerHeight ? below : rect.y - height - 10 >= 0 ? rect.y - height - 10 : window.innerHeight - height - 10
    bar.style.top = `${top}px`
    bar.style.left = `${clamp(rect.x + rect.width - width, 8, Math.max(8, window.innerWidth - width - 8))}px`
  }

  function setEdges(left: number, top: number, right: number, bottom: number) {
    const x1 = clamp(Math.min(left, right), 0, window.innerWidth)
    const y1 = clamp(Math.min(top, bottom), 0, window.innerHeight)
    const x2 = clamp(Math.max(left, right), 0, window.innerWidth)
    const y2 = clamp(Math.max(top, bottom), 0, window.innerHeight)
    rect = { x: x1, y: y1, width: x2 - x1, height: y2 - y1 }
  }

  cover.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isTrusted) return
    const target = event.target as HTMLElement
    if (bar.contains(target)) return
    event.preventDefault()
    cover.focus({ preventScroll: true })
    const kind = (target.dataset.handle as Handle | undefined) ?? (target === area ? 'move' : 'draw')
    drag = { kind, startX: event.clientX, startY: event.clientY, from: { ...rect } }
    if (kind === 'draw') rect = { x: event.clientX, y: event.clientY, width: 0, height: 0 }
    cover.setPointerCapture(event.pointerId)
    show(undefined)
    draw()
  })
  cover.addEventListener('pointermove', (event) => {
    if (!drag) return show(area.hidden ? offerAt(event.clientX, event.clientY) : undefined)
    const { kind, from, startX, startY } = drag
    const dx = event.clientX - startX
    const dy = event.clientY - startY
    if (kind === 'draw') setEdges(startX, startY, event.clientX, event.clientY)
    else if (kind === 'move') {
      const x = clamp(from.x + dx, 0, window.innerWidth - from.width)
      const y = clamp(from.y + dy, 0, window.innerHeight - from.height)
      rect = { ...from, x, y }
    } else {
      setEdges(
        from.x + (kind.includes('w') ? dx : 0),
        from.y + (kind.includes('n') ? dy : 0),
        from.x + from.width + (kind.includes('e') ? dx : 0),
        from.y + from.height + (kind.includes('s') ? dy : 0),
      )
    }
    draw()
  })
  for (const type of ['pointerup', 'pointercancel'] as const) {
    cover.addEventListener(type, (event) => {
      // A click without a drag means the window under it.
      const offer = type === 'pointerup' && drag?.kind === 'draw' && area.hidden && offerAt(event.clientX, event.clientY)
      if (offer) rect = { ...offer }
      drag = null
      draw()
      if (confirmOnRelease && type === 'pointerup') confirm()
    })
  }

  function onKey(event: KeyboardEvent) {
    const chosen = !area.hidden
    if (event.key === 'Escape') cancel()
    else if (event.key === 'Enter' && chosen && root.activeElement?.tagName !== 'BUTTON') confirm()
    else if (event.key.toLowerCase() === 'w' && offers.length) {
      turn = (turn + 1) % offers.length
      rect = { ...offers[turn]! }
      show(undefined)
      draw()
    } else if (event.key.startsWith('Arrow')) {
      // Without a mouse: arrows move the area, Shift with an arrow changes its size.
      if (!chosen) rect = { x: window.innerWidth / 4, y: window.innerHeight / 4, width: window.innerWidth / 2, height: window.innerHeight / 2 }
      const step = 10
      const dx = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0
      const dy = event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0
      if (event.shiftKey) setEdges(rect.x, rect.y, rect.x + Math.max(MIN_SIZE, rect.width + dx), rect.y + Math.max(MIN_SIZE, rect.height + dy))
      else rect = { ...rect, x: clamp(rect.x + dx, 0, window.innerWidth - rect.width), y: clamp(rect.y + dy, 0, window.innerHeight - rect.height) }
      draw()
    } else return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  function onResize() {
    // The page has moved under the area, for example because the side panel opened.
    rect = { x: 0, y: 0, width: 0, height: 0 }
    drag = null
    draw()
  }
  const stopScroll = (event: Event) => event.preventDefault()

  function finish() {
    done = true
    host.remove()
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('resize', onResize)
  }
  function cancel() {
    if (done) return
    finish()
    onCancel()
  }
  function confirm() {
    if (done || area.hidden) return
    finish()
    onConfirm(rect)
  }

  cover.addEventListener('wheel', stopScroll, { passive: false })
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('resize', onResize)
  document.documentElement.append(host)
  // The top layer lies above open dialogs of the page.
  host.popover = 'manual'
  host.showPopover()
  cover.focus({ preventScroll: true })
  return { remove: finish, offer: (areas: Rect[]) => void (offers = areas) }
}
