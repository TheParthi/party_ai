/**
 * A small bar beside selected text. It appears only on sites the user has allowed, only for text that is worth
 * asking about, and sends nothing until one of its buttons is pressed.
 */
import type { SelectionAction } from '@/shared/intents'
import type { ContentMessage } from '~/shared/messages'
import { selectionInPage } from '~/shared/page'
import { button, CLOSE_ICON, createLayer, MARK_ICON } from '@/shared/layer'

const MIN_CHARS = 3
const MAX_CHARS = 50_000
const GAP = 8

let layer: ReturnType<typeof createLayer> | null = null
let dismissed = false

function isEditable(node: Node | null): boolean {
  const element = node instanceof Element ? node : node?.parentElement
  return Boolean(element?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) || document.designMode === 'on'
}

export function meaningfulSelection(): Selection | null {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null
  const text = selection.toString().trim()
  // One letter, or a row of dots, is a slip of the mouse rather than something to ask about.
  if (text.length < MIN_CHARS || !/[\p{L}\p{N}]/u.test(text)) return null
  return isEditable(selection.anchorNode) || isEditable(document.activeElement) ? null : selection
}

function hide() {
  layer?.host.remove()
  layer = null
}

function send(action: SelectionAction) {
  const selection = selectionInPage()
  hide()
  if (!selection.text) return
  const message: ContentMessage = {
    type: 'selection',
    action,
    selection: { ...selection, text: selection.text.slice(0, MAX_CHARS) },
  }
  // After an update of the extension this old script can no longer reach it.
  chrome.runtime.sendMessage(message).catch(() => (dismissed = true))
}

function show(selection: Selection) {
  hide()
  const rects = selection.getRangeAt(0).getClientRects()
  const last = rects[rects.length - 1]
  if (!last) return
  layer = createLayer('.bar { position: fixed; animation: in .12s ease-out; } @keyframes in { from { opacity: 0 } } @media (prefers-reduced-motion: reduce) { .bar { animation: none } }')
  const bar = document.createElement('div')
  bar.className = 'bar'
  bar.setAttribute('role', 'toolbar')
  bar.setAttribute('aria-label', 'QuickAssist')
  bar.append(
    button(`${MARK_ICON}Ask`, { label: 'Ask QuickAssist about this text', className: 'main', onClick: () => send('ASK') }),
    button('Answer', { onClick: () => send('ANSWER') }),
    button('Explain', { onClick: () => send('EXPLAIN') }),
    button('Summarize', { onClick: () => send('SUMMARIZE') }),
    button(CLOSE_ICON, {
      label: 'Hide until this page is reloaded',
      className: 'icon',
      onClick: () => {
        dismissed = true
        hide()
      },
    }),
  )
  layer.root.append(bar)
  document.documentElement.append(layer.host)
  const { width, height } = bar.getBoundingClientRect()
  const below = last.bottom + GAP + height <= window.innerHeight
  bar.style.top = `${Math.max(GAP, below ? last.bottom + GAP : (rects[0]?.top ?? last.top) - GAP - height)}px`
  bar.style.left = `${Math.min(Math.max(GAP, last.right - width / 2), Math.max(GAP, window.innerWidth - width - GAP))}px`
}

function update() {
  if (dismissed) return
  const selection = meaningfulSelection()
  if (selection) show(selection)
  else hide()
}

const isOurs = (event: Event) => layer !== null && event.composedPath().includes(layer.host)

// The selection is final when the button or key is released; before that nothing is drawn or measured.
document.addEventListener('mouseup', (event) => !isOurs(event) && setTimeout(update), { passive: true })
document.addEventListener('keyup', (event) => (event.shiftKey || event.key === 'Shift') && update(), { passive: true })
document.addEventListener('mousedown', (event) => !isOurs(event) && hide(), { passive: true, capture: true })
document.addEventListener('keydown', (event) => event.key === 'Escape' && hide(), { passive: true, capture: true })
document.addEventListener('scroll', hide, { passive: true, capture: true })
window.addEventListener('blur', () => layer && !document.hasFocus() && hide())
