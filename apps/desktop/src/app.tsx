import { useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { followOtherPages, restoreSession } from '@/api/session'
import { watchSystemTheme } from '@/api/theme'
import { Panel } from '@/panel/panel'
import { followSession } from '@/panel/workspace'
import { CloseQuestion } from './close-question'
import { watchConnection } from './connection'
import { Frame } from './frame'
import { handleKeys } from './keys'
import { loadSettings, useSettings } from './settings'
import { Welcome } from './views/welcome'

export function App() {
  const { welcomed } = useSettings()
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
  watchConnection()
  await loadSettings()
  void restoreSession()
  createRoot(root).render(<App />)
}
