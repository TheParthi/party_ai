/** The main window: a list of places on the grey frame, and the place that is open on the white sheet. */
import { useSyncExternalStore, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { Captions, CircleAlert, CircleCheck, CircleDashed, Cpu, Gauge, History, MessageCircleQuestion, Settings, SquarePen, type LucideIcon } from 'lucide-react'
import { platform } from '@platform'
import { Button } from '@ui/button'
import { cn } from '@ui/lib/utils'
import { api } from '@/api/client'
import { useCurrentUser } from '@/api/session'
import { useChat } from '@/panel/chat'
import { isBlank, WideFrame } from '@/panel/header'
import { ListeningBar } from '@/panel/listening-bar'
import { CONVERSATIONS } from '@/panel/query'
import { CurrentView, useShell } from '@/panel/shell'
import { openConversation, showChat, startNew, update, useWorkspace, type View } from '@/panel/workspace'
import { checkConnection, useConnection } from './connection'

const WIDE = '(min-width: 800px)'
const wideQuery = () => window.matchMedia(WIDE)
const useIsWide = () =>
  useSyncExternalStore(
    (changed) => {
      const query = wideQuery()
      query.addEventListener('change', changed)
      return () => query.removeEventListener('change', changed)
    },
    () => wideQuery().matches,
  )

export function Frame() {
  const wide = useIsWide()
  useShell()
  return (
    <WideFrame value={wide}>
      <div className="flex h-dvh">
        {wide && <Places />}
        <div className="flex min-w-0 flex-1 flex-col">
          <Offline />
          <ListeningBar />
          <CurrentView />
        </div>
      </div>
    </WideFrame>
  )
}

const PLACES: { view: View; label: string; icon: LucideIcon }[] = [
  { view: 'chat', label: 'Assistant', icon: MessageCircleQuestion },
  { view: 'conversations', label: 'Conversations', icon: History },
  { view: 'meeting', label: 'Meeting', icon: Captions },
  ...platform.views.map(({ id, label, icon }) => ({ view: id, label, icon })),
  { view: 'models', label: 'Models', icon: Cpu },
  { view: 'usage', label: 'Usage', icon: Gauge },
  { view: 'settings', label: 'Settings', icon: Settings },
]

function Places() {
  const { view } = useWorkspace()
  const chat = useChat()
  return (
    <aside aria-label="QuickAssist" className="flex w-60 shrink-0 flex-col pl-2">
      <div className="flex min-h-12 items-center pr-2">
        <Button variant="ghost" className="w-full justify-start gap-2.5 px-3" disabled={isBlank(chat) && view === 'chat'} onClick={startNew}>
          <SquarePen aria-hidden />
          New conversation
        </Button>
      </div>
      <nav aria-label="Places">
        <ul>
          {PLACES.map(({ view: id, label, icon: Icon }) => (
            <li key={id}>
              <Row current={view === id} onClick={() => (id === 'chat' ? showChat() : update({ view: id }))}>
                <Icon aria-hidden className="size-4 shrink-0" />
                {label}
              </Row>
            </li>
          ))}
        </ul>
      </nav>
      <Recent />
      <Status />
    </aside>
  )
}

/** The current one is a tab of the sheet beside it, as the ways to ask are below. */
function Row({ current, onClick, children }: { current: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-current={current ? 'page' : undefined}
      onClick={onClick}
      className="flex h-9 w-full items-center gap-2.5 rounded-l-control px-3 text-left text-sm text-muted hover:text-ink focus-visible:-outline-offset-2 aria-[current]:bg-sheet aria-[current]:font-semibold aria-[current]:text-ink pointer-coarse:h-11"
    >
      {children}
    </button>
  )
}

function Recent() {
  const open = useChat().conversationId
  const { view } = useWorkspace()
  const recent = useQuery({
    queryKey: [...CONVERSATIONS, 'recent'],
    queryFn: () => api.get<Schema<'Page_ConversationOut_'>>('/conversations', { query: { limit: 12 } }),
  })
  const items = recent.data?.items ?? []
  if (items.length === 0) return <div className="flex-1" />
  return (
    <section aria-label="Recent conversations" className="mt-4 flex min-h-0 flex-1 flex-col">
      <h2 className="px-3 pb-1 text-xs text-muted">Recent</h2>
      <ul className="min-h-0 flex-1 overflow-y-auto pr-2">
        {items.map(({ id, title }) => (
          <li key={id}>
            <button
              type="button"
              title={title}
              aria-current={(view === 'chat' && open === id) || undefined}
              onClick={() => openConversation(id)}
              className="block h-8 w-full truncate rounded-control px-3 text-left text-sm text-muted hover:bg-sunken hover:text-ink focus-visible:-outline-offset-2 aria-[current]:font-medium aria-[current]:text-ink pointer-coarse:h-11"
            >
              {title}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

const CONNECTION = {
  online: { icon: CircleCheck, color: 'text-success', words: 'Connected' },
  offline: { icon: CircleAlert, color: 'text-danger', words: 'Not connected' },
  unknown: { icon: CircleDashed, color: 'text-muted', words: 'Connecting' },
}

function Status() {
  const user = useCurrentUser()
  const { icon: Icon, color, words } = CONNECTION[useConnection()]
  return (
    <div className="mr-2 border-t px-3 py-3 text-xs">
      <p className="truncate font-medium" title={user.email}>
        {user.full_name}
      </p>
      <p role="status" className="flex items-center gap-1.5 text-muted">
        <Icon aria-hidden className={cn('size-3.5', color)} />
        {words}
      </p>
    </div>
  )
}

/** Above whatever is open. What the user has typed or read stays where it is. */
export function Offline() {
  if (useConnection() !== 'offline') return null
  return (
    <div role="alert" className="flex items-center gap-3 border-b bg-sunken px-4 py-2 text-sm">
      <CircleAlert aria-hidden className="size-4 shrink-0 text-danger" />
      <p className="min-w-0 flex-1">
        <span className="font-medium">Your server does not answer.</span>{' '}
        <span className="text-muted">What you see and type stays here. QuickAssist keeps trying.</span>
      </p>
      <Button size="sm" onClick={() => void checkConnection()}>
        Try now
      </Button>
    </div>
  )
}
