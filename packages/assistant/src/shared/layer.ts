import logo from '../../../ui/brand/logo-small.svg?raw'
import type { Theme } from '../api/theme'

/** Scripts in a page do not see the settings, so the one that asks for them leaves the look of the account here. */
export const look = globalThis as { quickassistTheme?: Theme }
const SCHEMES: Record<Theme, string> = { DARK: 'dark', LIGHT: 'light', SYSTEM: 'light dark' }

/**
 * The tokens of packages/ui/src/theme.css. `!important`, because a page may style everything in it, and so our host. The colour of
 * what can be pressed is the host's choice: the Windows application, which has no green, sets the `--quickassist-*` ones.
 */
const TOKENS = Object.entries({
  sheet: 'light-dark(#ffffff, #0d0d0d)',
  sunken: 'light-dark(#f3f3f2, #1c1c1c)',
  ink: 'light-dark(#1c1c1b, #f2f2f2)',
  muted: 'light-dark(#5c5c5a, #b0b0b0)',
  rule: 'light-dark(#dcdcda, #2e2e2e)',
  edge: 'light-dark(#dcdcda, #454545)',
  control: 'light-dark(#858583, #7f7f7f)',
  signal: 'var(--quickassist-signal, #4fcf80)',
  'signal-hover': 'var(--quickassist-signal-hover, light-dark(#36b869, #74dd9b))',
  'signal-ink': 'var(--quickassist-signal-ink, #04140b)',
  danger: 'light-dark(#b3261e, #ff9186)',
  'code-text': 'light-dark(#0b5a78, #8fcbe3)',
  'code-value': 'light-dark(#7a4a00, #f0c879)',
}).map(([name, value]) => `--${name}: ${value} !important;`)

/** A place for our interface inside a web page: out of reach of the page's styles and scripts. */
export function createLayer(css: string) {
  const host = document.createElement('div')
  host.style.cssText = 'all: initial !important; position: fixed !important; inset: 0 auto auto 0 !important; z-index: 2147483647 !important;'
  // Closed, so scripts of the page cannot press our buttons or read what they show.
  const root = host.attachShadow({ mode: 'closed' })
  const style = document.createElement('style')
  style.textContent = `
    :host { color-scheme: ${SCHEMES[look.quickassistTheme ?? 'DARK']} !important; ${TOKENS.join(' ')} }
    /* In the top layer the host would have a backdrop, which the page may colour. */
    :host::backdrop { display: none !important; }
    /* Formulas keep the sizes and the font that the browser has for them. */
    :where(:not(math, math *)) { box-sizing: border-box; font: 500 14px/20px "Segoe UI", system-ui, sans-serif; }
    .bar { display: flex; align-items: center; gap: 2px; padding: 4px; border-radius: 10px; background: var(--sheet);
      color: var(--ink); border: 1px solid var(--edge); box-shadow: 0 1px 2px rgb(0 0 0 / .1), 0 10px 28px -8px rgb(0 0 0 / .35); }
    button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 32px; min-width: 32px;
      padding: 0 10px; border-radius: 6px; cursor: pointer; font: 600 14px/20px "Segoe UI", system-ui, sans-serif; white-space: nowrap; }
    button:hover { background: var(--sunken); }
    button:focus-visible { outline: 2px solid var(--ink); outline-offset: -2px; }
    button.main { background: var(--signal); color: var(--signal-ink); }
    button.main:hover { background: var(--signal-hover); }
    button.icon { padding: 0; }
    button:disabled { cursor: not-allowed; opacity: .5; }
    ::-webkit-scrollbar { width: 10px; height: 10px; }
    ::-webkit-scrollbar-thumb { border: 3px solid transparent; border-radius: 5px; background: var(--control) padding-box; }
    ::-webkit-scrollbar-corner { background: transparent; }
    svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    @media (pointer: coarse) { button { min-height: 44px; min-width: 44px; } }
    ${css}`
  root.append(style)
  return { host, root }
}

/** The nearest modal dialog around `node`, also through shadow trees. Null without one. */
function modalAround(node: Node | null): HTMLDialogElement | null {
  for (let at = node; at; at = at instanceof ShadowRoot ? at.host : at.parentNode) {
    if (at instanceof HTMLDialogElement && at.matches(':modal')) return at
  }
  return null
}

/** Whether the page has something in its top layer: a modal dialog, a popover, or something that fills the whole screen. */
const hasTopLayer = () => Boolean(document.fullscreenElement || document.querySelector(':modal, :popover-open'))

/**
 * Puts it above everything in the page, also above its open dialogs and above what fills the whole screen. `from` is where
 * the user is: everything outside a modal dialog is out of reach for the mouse, so the host goes into the dialog around
 * that place, and comes out again when the page closes or removes the dialog. `onMove` hears of that. The function
 * returned ends the watching: for when the host is removed on purpose.
 */
export function raise(host: HTMLElement, from: Node | null = document.activeElement, onMove?: () => void): () => void {
  const dialog = modalAround(from) ?? [...document.querySelectorAll('dialog[open]')].findLast((one) => one.matches(':modal')) ?? null
  ;(dialog ?? document.documentElement).append(host)
  host.popover = 'manual'
  // Where the page has nothing in the top layer, z-index is enough, and the page's rules for popovers do not reach the host.
  const show = () => {
    if (host.isConnected && hasTopLayer() && !host.matches(':popover-open')) host.showPopover()
  }
  show()
  document.addEventListener('fullscreenchange', show)
  if (!dialog) return () => document.removeEventListener('fullscreenchange', show)
  const modal = dialog
  const watcher = new MutationObserver(() => out())
  const stop = () => {
    document.removeEventListener('fullscreenchange', show)
    modal.removeEventListener('close', out)
    watcher.disconnect()
  }
  // The dialog goes: the host is then invisible, inside something closed or removed, and the page would never give it back.
  function out() {
    if (modal.isConnected && modal.matches(':modal') && host.parentNode === modal) return
    stop()
    document.documentElement.append(host)
    show()
    onMove?.()
  }
  modal.addEventListener('close', out)
  watcher.observe(document.documentElement, { childList: true, subtree: true })
  return stop
}

export const icon = (paths: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`
export const CLOSE_ICON = icon('<path d="M18 6 6 18M6 6l12 12"/>')
/** The logo. It keeps its own colours. */
export const MARK_ICON = logo.replace('<svg ', '<svg aria-hidden="true" style="width:18px;height:18px;stroke:none" ')

export function button(html: string, options: { label?: string; className?: string; onClick: () => void }) {
  const element = document.createElement('button')
  element.type = 'button'
  element.innerHTML = html
  if (options.className) element.className = options.className
  if (options.label) {
    element.setAttribute('aria-label', options.label)
    element.title = options.label
  }
  // Keep the page's selection and focus where they are.
  element.addEventListener('mousedown', (event) => event.preventDefault())
  element.addEventListener('click', (event) => event.isTrusted && options.onClick())
  return element
}
