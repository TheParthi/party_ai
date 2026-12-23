/** Chrome cannot ask for the microphone inside a side panel, so this page asks once. */
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Button } from '@ui/button'
import { watchSystemTheme } from '@/api/theme'
import '@/index.css'

function Microphone() {
  const [state, setState] = useState<'ask' | 'allowed' | 'refused' | 'missing'>('ask')
  async function ask() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      // Only the permission was wanted.
      for (const track of stream.getTracks()) track.stop()
      setState('allowed')
    } catch (error) {
      setState((error as Error).name === 'NotFoundError' ? 'missing' : 'refused')
    }
  }
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">{state === 'allowed' ? 'The microphone is ready' : 'Let QuickAssist hear you'}</h1>
      <div role="status" className="text-pretty text-muted">
        {state === 'ask' && 'Chrome will ask whether QuickAssist may use your microphone. It listens only after you press “Start listening”, and never on its own.'}
        {state === 'allowed' && 'Close this tab, go back to the meeting, and press “Start listening” again.'}
        {state === 'refused' && 'Chrome did not allow it. Press the icon to the left of the address above, allow the microphone, then ask again.'}
        {state === 'missing' && 'No microphone is connected. Connect one, then ask again.'}
      </div>
      <div>
        {state === 'allowed' ? (
          <Button variant="primary" onClick={() => window.close()}>
            Close this tab
          </Button>
        ) : (
          <Button variant="primary" onClick={() => void ask()}>
            Allow the microphone
          </Button>
        )}
      </div>
    </main>
  )
}

watchSystemTheme()
createRoot(document.getElementById('root')!).render(<Microphone />)
