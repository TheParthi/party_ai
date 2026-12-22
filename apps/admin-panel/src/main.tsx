import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { restoreSession } from './lib/session'
import { watchSystemTheme } from './lib/theme'
import './index.css'

watchSystemTheme()
void restoreSession()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
