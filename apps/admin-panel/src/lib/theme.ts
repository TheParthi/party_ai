import type { Schema } from '@quickassist/shared-types'

export type Theme = Schema<'Theme'>

const KEY = 'qa-theme'
const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)')
let current: Theme = 'SYSTEM'

function paint() {
  const dark = current === 'DARK' || (current === 'SYSTEM' && systemDark().matches)
  document.documentElement.classList.toggle('dark', dark)
}

/** Show a theme now and remember it for the next page load. public/theme.js reads the same key. */
export function applyTheme(theme: Theme) {
  current = theme
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    // Storage can be blocked; the account still keeps the choice.
  }
  paint()
}

export function watchSystemTheme() {
  try {
    current = (localStorage.getItem(KEY) as Theme | null) ?? 'SYSTEM'
  } catch {
    current = 'SYSTEM'
  }
  systemDark().addEventListener('change', paint)
}
