import { useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { followOtherPages, restoreSession } from '@/api/session'
import { watchSystemTheme } from '@/api/theme'
import { chat } from '@/panel/chat'
import { Panel } from '@/panel/panel'
import { CONVERSATIONS, queryClient } from '@/panel/query'
import { followSession } from '@/panel/workspace'
import { CloseQuestion } from './close-question'
import { watchConnection } from './connection'
import { Frame } from './frame'
import { handleKeys } from './keys'
import { isPanel, onSaved, tellSaved } from './native'
import { Overlay } from './overlay/overlay'
import { loadSettings, useSettings } from './settings'
import { Welcome } from './views/welcome'

export function App() {
  const { welcomed } = useSettings()
  if (isPanel()) return <Panel Whole={Overlay} />
  return (
    <>
      {welcomed ? <Panel Frame={MainFrame} /> : <Welcome />}
      <CloseQuestion />
    </>
  )
}

function MainFrame() {
  useEffect(() => {
    window.addEventListener('keydown', handleKeys)
    return () => window.removeEventListener('keydown', handleKeys)
  }, [])
  return <Frame />
}

export async function startApp(root: HTMLElement) {
  watchSystemTheme()
  followOtherPages()
  followSession()
  const refresh = () => void queryClient.invalidateQueries({ queryKey: CONVERSATIONS })
  chat.onSaved = () => {
    refresh()
    tellSaved()
  }
  onSaved(refresh)
  watchConnection()
  document.documentElement.classList.add('desktop')
  if (isPanel()) document.documentElement.classList.add('bar')
  await loadSettings()
  void restoreSession()
  createRoot(root).render(<App />)
}
