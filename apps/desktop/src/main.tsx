import '@/index.css'
import './theme.css'
import { windowLabel } from './native'

/** A menu with "Reload" and "Print" belongs to a browser. The one for editing and copying text stays. */
window.addEventListener('contextmenu', (event) => {
  const editable = (event.target as HTMLElement).closest('input,textarea')
  if (import.meta.env.PROD && !editable && !window.getSelection()?.toString()) event.preventDefault()
})

if (windowLabel().startsWith('capture-')) void import('./capture-layer').then(({ startLayer }) => startLayer())
else void import('./app').then(({ startApp }) => startApp(document.getElementById('root')!))
