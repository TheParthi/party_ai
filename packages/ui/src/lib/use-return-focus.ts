import { useRef } from 'react'

const FIELD = 'form input:not([type=hidden]), form textarea, form [role=combobox], form [role=radio][aria-checked=true]'

/**
 * Dialogs here are opened from state, so Radix does not know what opened them. Spread this on the dialog
 * content to give focus back to that button, or to the page when the button is gone.
 */
export function useReturnFocus() {
  const opener = useRef<Element | null>(null)
  return {
    onOpenAutoFocus: (event: Event) => {
      opener.current = document.activeElement === document.body ? null : document.activeElement
      // Start at the first field instead of the Close button.
      const field = (event.currentTarget as HTMLElement).querySelector<HTMLElement>(FIELD)
      if (!field) return
      event.preventDefault()
      field.focus()
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault()
      const target = opener.current?.isConnected ? opener.current : document.getElementById('content')
      if (target instanceof HTMLElement) target.focus({ preventScroll: true })
    },
  }
}
