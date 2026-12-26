/** The menu behind the toolbar icon. Small on purpose: it has to be there the moment the icon is clicked. */
import { useEffect, useState, type ReactNode } from 'react'
import { Captions, Code, Crop, Settings, TextSelect, type LucideIcon } from 'lucide-react'
import { Button } from '@ui/button'
import { allowanceTone, describeTracker, isUsedUp, type ProductAccess } from '@ui/lib/allowance'
import { cn } from '@ui/lib/utils'
import { api } from '@/api/client'
import { useSession, type SessionState } from '@/api/session'
import { Highlight } from '@/shared/highlight'
import type { IntentBody, SelectedText } from '@/shared/intents'
import { Keys } from '@/shared/keys'
import { logError } from '@/shared/log'
import { sendToBackground } from '~/shared/messages'
import { lastReady, readyTasks, rememberReady, type AssistantConfig } from '@/shared/ready'
import { sendIntent } from '~/shared/intents'
import { isPanelOpen, openPanel } from '~/shared/panel'
import { useKeys } from '~/shared/shortcuts'
import { activeTab, readSelection } from '~/shared/tabs'

type Page = { tab: chrome.tabs.Tab; selection: SelectedText | null; problem: string | null }

/** Opening the popup counts as a click on the toolbar, which lets us read this page's selection. */
function usePage() {
  const [page, setPage] = useState<Page | null>(null)
  useEffect(() => {
    void activeTab()
      .then(async (tab) => {
        setPage({ tab, selection: null, problem: null })
        const found = await readSelection(tab).catch((error: Error) => error.message)
        if (typeof found === 'string') setPage({ tab, selection: null, problem: found })
        else setPage({ tab, selection: found.text ? found : null, problem: found.text ? null : 'Select text on the page first.' })
      })
      .catch((error) => logError('popup', error))
  }, [])
  return page
}

/** What the server can do, and where its website is. */
function useServer(signedIn: boolean) {
  const [ready, setReady] = useState(lastReady)
  const [website, setWebsite] = useState('')
  useEffect(() => {
    if (!signedIn) return
    api.get<AssistantConfig>('/assistant/config').then(
      (config) => {
        const tasks = readyTasks(config)
        rememberReady(tasks)
        setReady(tasks)
        setWebsite(config.website_url)
      },
      (error) => logError('popup', error),
    )
  }, [signedIn])
  return { ready, website }
}

/** Undefined until the server has answered, so that no number is ever a guess. */
function useAccess(signedIn: boolean) {
  const [access, setAccess] = useState<ProductAccess | null>()
  useEffect(() => {
    if (!signedIn) return
    api.get<ProductAccess>('/account/allowance').then(setAccess, (error) => {
      setAccess(null)
      logError('popup', error)
    })
  }, [signedIn])
  return access
}

/** Chrome opens the panel only while it handles the click, so nothing may be awaited before `open`. */
function leave(tabId: number, send: () => Promise<unknown>) {
  const opened = openPanel(tabId)
  void Promise.allSettled([opened, send()]).then(() => window.close())
}

export function Popup() {
  const page = usePage()
  const session = useSession()
  const keys = useKeys()
  const isSignedIn = session.status === 'signed-in'
  const { ready, website } = useServer(isSignedIn)
  const access = useAccess(isSignedIn)
  const selection = page?.selection ?? null
  const tabId = page?.tab.id
  const [isOpen, setIsOpen] = useState(false)
  useEffect(() => {
    if (tabId !== undefined) isPanelOpen(tabId).then(setIsOpen, (error) => logError('popup', error))
  }, [tabId])

  const go = (body: IntentBody) => () => {
    if (tabId !== undefined) leave(tabId, () => sendIntent(tabId, body))
  }
  const hide = () => {
    if (tabId !== undefined) void sendIntent(tabId, { kind: 'toggle' }).then(() => window.close())
  }
  const capture = () => {
    if (tabId !== undefined) void sendToBackground({ type: 'command', command: 'capture-region', tabId }).then(() => window.close())
  }

  return (
    <main className="w-75 bg-sheet">
      <header className="flex items-center gap-2 px-4 pt-3.5 pb-3">
        <img src="./icons/32.png" alt="" className="size-6" />
        <h1 className="font-semibold">Party</h1>
      </header>
      <div className="px-3 pb-2">
        <Button variant={selection ? 'secondary' : 'primary'} className="w-full justify-between px-3" disabled={!page} onClick={isOpen ? hide : go({ kind: 'open', mode: 'ask' })}>
          {isOpen ? 'Hide the assistant' : 'Open the assistant'}
          {keys?.['toggle-panel'] && <KeyHint>{keys['toggle-panel']}</KeyHint>}
        </Button>
      </div>
      <div className="border-b px-1 pb-2">
        <Row
          icon={TextSelect}
          keys={keys?.['ask-selection']}
          disabled={!selection}
          onClick={selection ? go({ kind: 'selection', action: 'ASK', selection }) : undefined}
          note={selection ? <Highlight text={selection.text} className="mt-0.5 line-clamp-2" /> : page?.problem}
        >
          Ask about selected text
        </Row>
        {ready.includes('IMAGE') && (
          <Row icon={Crop} keys={keys?.['capture-region']} disabled={!page} onClick={capture}>
            Capture part of the page
          </Row>
        )}
        <Row icon={Code} keys={keys?.['open-coding']} disabled={!page} onClick={go({ kind: 'open', mode: 'code' })}>
          Code
        </Row>
        {ready.includes('MEETING_STT') && (
          <Row icon={Captions} disabled={!page} onClick={go({ kind: 'meeting' })}>
            Listen to this meeting
          </Row>
        )}
      </div>
      {isSignedIn && access !== null && <Left access={access} website={website} />}
      <footer className="flex items-center gap-2 py-1.5 pr-1.5 pl-4">
        <p className="min-w-0 flex-1 truncate text-xs text-muted">{describe(session)}</p>
        <Button variant="ghost" size="sm" disabled={!page} onClick={go({ kind: 'settings' })}>
          <Settings aria-hidden />
          Settings
        </Button>
      </footer>
    </main>
  )
}

/** What is left of the plan, in the words of the panel. */
function Left({ access, website }: { access?: ProductAccess; website: string }) {
  // Keeps the place, so that nothing moves under the mouse.
  if (!access) return <p className="min-h-10 border-b" />
  const tracker = describeTracker(access.allowances)
  const tones = access.allowances.map(allowanceTone)
  const isShort = access.source === 'NONE' || access.allowances.some(isUsedUp)
  return (
    <div className="flex min-h-10 items-center gap-2 border-b py-1.5 pr-1.5 pl-4">
      <p className={cn('min-w-0 flex-1 text-xs tabular-nums', tones.includes('danger') ? 'text-danger' : tones.includes('warning') ? 'text-warning' : 'text-muted')}>
        {access.source === 'NONE' ? 'No plan yet' : tracker ? `Left: ${tracker}` : 'No limits'}
      </p>
      {isShort && /^https?:\/\//.test(website) && (
        <Button asChild variant="secondary" size="sm">
          <a href={`${website}/pricing`} target="_blank" rel="noopener noreferrer">
            See plans
          </a>
        </Button>
      )}
    </div>
  )
}

function describe(session: SessionState) {
  switch (session.status) {
    case 'signed-in':
      return session.user.email
    case 'signed-out':
      return 'Not signed in'
    case 'unreachable':
      return 'The server does not answer'
    case 'restoring':
      return 'Checking your sign-in'
  }
}

const KeyHint = ({ children }: { children: string }) => <span className="font-normal opacity-80">{<Keys>{children}</Keys>}</span>

type RowProps = {
  icon: LucideIcon
  keys?: string
  note?: ReactNode
  disabled?: boolean
  onClick?: () => void
  children: ReactNode
}

function Row({ icon: Icon, keys, note, disabled, onClick, children }: RowProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-10 w-full items-start gap-3 rounded-control px-3 py-2 text-left text-sm hover:bg-sunken focus-visible:-outline-offset-2 disabled:cursor-default disabled:hover:bg-transparent pointer-coarse:min-h-11"
    >
      <Icon aria-hidden className="mt-0.75 size-4 shrink-0 text-muted" />
      <span className="min-w-0 flex-1">
        <span className={cn('flex items-baseline justify-between gap-2', disabled && 'text-muted')}>
          {children}
          {keys && !disabled && <KeyHint>{keys}</KeyHint>}
        </span>
        {note && <span className="block text-xs text-muted">{note}</span>}
      </span>
    </button>
  )
}
