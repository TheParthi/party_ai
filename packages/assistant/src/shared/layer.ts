/** A place for our interface inside a web page: out of reach of the page's styles and scripts. */
export function createLayer(css: string) {
  const host = document.createElement('div')
  host.style.cssText = 'all: initial !important; position: fixed !important; inset: 0 auto auto 0 !important; z-index: 2147483647 !important;'
  // Closed, so scripts of the page cannot press our buttons or read what they show.
  const root = host.attachShadow({ mode: 'closed' })
  const style = document.createElement('style')
  style.textContent = `
    :host { color-scheme: light dark; }
    * { box-sizing: border-box; font: 500 14px/20px "Segoe UI", system-ui, sans-serif; }
    .bar { display: flex; align-items: center; gap: 2px; padding: 4px; border-radius: 10px; background: light-dark(#fff, #212121);
      color: light-dark(#1c1c1b, #f0f0f0); border: 1px solid light-dark(#dcdcda, #4a4a4a); box-shadow: 0 1px 2px rgb(0 0 0 / .1), 0 10px 28px -8px rgb(0 0 0 / .35); }
    button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 32px; min-width: 32px;
      padding: 0 10px; border-radius: 6px; cursor: pointer; font: 600 14px/20px "Segoe UI", system-ui, sans-serif; white-space: nowrap; }
    button:hover { background: light-dark(#f3f3f2, #333); }
    button:focus-visible { outline: 2px solid light-dark(#1c1c1b, #f0f0f0); outline-offset: -2px; }
    button.main { background: #ffbe1a; color: #1c1c1b; }
    button.main:hover { background: #f2ad00; }
    button.icon { padding: 0; }
    button:disabled { cursor: not-allowed; opacity: .5; }
    svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    @media (pointer: coarse) { button { min-height: 44px; min-width: 44px; } }
    ${css}`
  root.append(style)
  return { host, root }
}

export const icon = (paths: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`
export const CLOSE_ICON = icon('<path d="M18 6 6 18M6 6l12 12"/>')
export const MARK_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true" style="width:20px;height:20px;stroke-width:3.5"><circle cx="11.5" cy="11.5" r="7"/><path d="m14 14 6 6"/></svg>'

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
