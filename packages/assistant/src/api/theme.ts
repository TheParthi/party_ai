import type { Schema } from '@quickassist/shared-types'

export type Theme = Schema<'Theme'>

const KEY = 'qa-theme'
const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)')
/** A part of the program can have a theme of its own, whatever the account says. */
let own: Theme | null = null
let current = (localStorage.getItem(KEY) as Theme | null) ?? 'SYSTEM'

function paint() {
  const theme = own ?? current
  const dark = theme === 'DARK' || (theme === 'SYSTEM' && systemDark().matches)
  document.documentElement.classList.toggle('dark', dark)
}

/** The account keeps the choice; localStorage lets public/theme.js paint the next page without a flash. */
export function applyTheme(theme: Theme) {
  current = theme
  localStorage.setItem(KEY, theme)
  paint()
}

export function setOwnTheme(theme: Theme) {
  own = theme
  paint()
}

export const watchSystemTheme = () => systemDark().addEventListener('change', paint)
