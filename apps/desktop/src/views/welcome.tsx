import { useEffect, useState } from 'react'
import { CircleAlert, CircleCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@ui/button'
import { getBackendUrl } from '@/api/session'
import { ServerAddress } from '@/panel/views/server-address'
import { checkConnection, useConnection } from '~/connection'
import { Keys } from '@/shared/keys'
import { native } from '~/native'
import { changeSettings } from '~/settings'
import { StartWithWindows, SwitchRow } from './this-computer'

/** The first start: is the right server there, and may QuickAssist open by itself? */
export function Welcome() {
  const connection = useConnection()
  const [shortcuts, setShortcuts] = useState(true)
  const server = getBackendUrl()
  useEffect(() => void checkConnection(), [server])
  async function begin() {
    if (shortcuts) await native.turnShortcuts(true).catch((problem) => toast.error(String(problem)))
    await changeSettings({ welcomed: true })
    await native.begin()
  }
  return (
    <main className="flex min-h-dvh flex-col bg-sheet min-[800px]:flex-row">
      <div className="bg-signal px-5 pt-14 pb-5 text-signal-ink min-[800px]:flex min-[800px]:flex-1 min-[800px]:items-end min-[800px]:p-12">
        <p className="text-poster min-[800px]:text-poster-wide">Ask about anything on your screen.</p>
      </div>
      <div className="flex flex-1 flex-col gap-6 px-5 py-6 min-[800px]:max-w-md min-[800px]:p-12">
        <div className="space-y-2">
          <h1 className="text-xl font-semibold">Welcome to QuickAssist</h1>
          <p className="text-sm text-muted">
            A text, a picture, a piece of code: bring it here and ask. Your conversations are the same here and in the browser extension.
          </p>
        </div>
        <section aria-label="Server" className="space-y-3 border-t pt-5">
          <ServerAddress hint="Your administrator can tell you." />
          <p role="status" className="flex items-start gap-2 text-sm">
            {connection === 'online' && (
              <>
                <CircleCheck aria-hidden className="mt-0.75 size-4 shrink-0 text-success" />
                This server answers.
              </>
            )}
            {connection === 'offline' && (
              <>
                <CircleAlert aria-hidden className="mt-0.75 size-4 shrink-0 text-danger" />
                This server does not answer. It may be switched off, or the address may be wrong.
              </>
            )}
            {connection === 'unknown' && <span className="text-muted">Looking for the server</span>}
          </p>
        </section>
        <section aria-label="Start" className="space-y-5 border-t pt-5">
          <SwitchRow title="Shortcuts in every program" checked={shortcuts} onChange={setShortcuts}>
            <Keys>Ctrl+1</Keys> hides or shows QuickAssist, <Keys>Ctrl+2</Keys> sends a picture of your screen and answers it, <Keys>Ctrl+3</Keys> listens. Browsers then no longer get these keys. You can
            change all of them later.
          </SwitchRow>
          <StartWithWindows />
        </section>
        <Button variant="primary" className="mt-auto w-full" onClick={() => void begin()}>
          Continue to sign in
        </Button>
      </div>
    </main>
  )
}
