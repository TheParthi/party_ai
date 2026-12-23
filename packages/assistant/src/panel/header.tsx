import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { ArrowLeft, Captions, Cpu, Gauge, History, LogOut, Menu, Settings, SquarePen } from 'lucide-react'
import { toast } from 'sonner'
import { platform } from '@platform'
import { Button } from '@ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@ui/dropdown-menu'
import { cn } from '@ui/lib/utils'
import { signOut, useCurrentUser } from '@/api/session'
import { useChat, type ChatState } from './chat'
import { showChat, startNew, update } from './workspace'

/** True where the views have a list of their own beside them, so that the bar needs no menu and no way back. */
export const WideFrame = createContext(false)

const barClasses = 'flex min-h-12 w-full shrink-0 items-center gap-1 px-2'
/** In a wide window the title stands over the column it names. */
const CHAT_COLUMN = 'mx-auto max-w-3xl'
const PAGE_COLUMN = 'mx-auto max-w-2xl'

function titleOf({ title, messages, activity }: ChatState) {
  if (activity === 'loading') return 'Opening the conversation'
  const first = messages.find((message) => message.author === 'USER')
  // Named as the server names it.
  const answered = first?.details?.kind && first.details.source ? first.details.note || first.details.source.text : null
  return title ?? answered ?? first?.content ?? 'New conversation'
}

/** There is nothing to leave behind. */
export const isBlank = ({ messages, activity, error }: ChatState) => messages.length === 0 && activity === 'idle' && !error

export function ChatHeader() {
  const chat = useChat()
  const wide = useContext(WideFrame)
  return (
    <header className={cn(barClasses, wide && CHAT_COLUMN)}>
      <h1 className="min-w-0 flex-1 truncate px-2 text-sm font-medium text-muted">{titleOf(chat)}</h1>
      {!wide && (
        <>
          {platform.HeaderActions && <platform.HeaderActions />}
          <Button variant="ghost" size="icon" aria-label="New conversation" title="New conversation" disabled={isBlank(chat)} onClick={startNew}>
            <SquarePen aria-hidden />
          </Button>
          <PanelMenu />
        </>
      )}
    </header>
  )
}

function PanelMenu() {
  const user = useCurrentUser()
  const leaving = useMutation({ mutationFn: signOut, onError: (error) => toast.error(error.message) })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Menu" title="Menu">
          <Menu aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem icon={History} onSelect={() => update({ view: 'conversations' })}>
          Conversations
        </DropdownMenuItem>
        {platform.listener && (
          <DropdownMenuItem icon={Captions} onSelect={() => update({ view: 'meeting' })}>
            Meeting
          </DropdownMenuItem>
        )}
        {platform.views.map(({ id, label, icon }) => (
          <DropdownMenuItem key={id} icon={icon} onSelect={() => update({ view: id })}>
            {label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem icon={Cpu} onSelect={() => update({ view: 'models' })}>
          Models
        </DropdownMenuItem>
        <DropdownMenuItem icon={Gauge} onSelect={() => update({ view: 'usage' })}>
          Usage
        </DropdownMenuItem>
        <DropdownMenuItem icon={Settings} onSelect={() => update({ view: 'settings' })}>
          Settings
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="truncate">{user.email}</DropdownMenuLabel>
        <DropdownMenuItem icon={LogOut} disabled={leaving.isPending} onSelect={() => leaving.mutate()}>
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A page of its own in place of the conversation. Its title takes the focus, so the change is announced. */
/** With `fixed`, the parts of the page scroll and the page itself does not. */
export function ViewPage({ title, children, fixed }: { title: string; children: ReactNode; fixed?: boolean }) {
  const wide = useContext(WideFrame)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <>
      <header className={cn(barClasses, wide && (fixed ? 'px-4' : PAGE_COLUMN))}>
        {!wide && (
          <Button variant="ghost" size="icon" aria-label="Back to the conversation" title="Back to the conversation" onClick={showChat}>
            <ArrowLeft aria-hidden />
          </Button>
        )}
        <h1 ref={heading} tabIndex={-1} className={cn('text-sm font-semibold outline-none', wide ? 'px-2' : 'px-1')}>
          {title}
        </h1>
      </header>
      {fixed ? (
        <main id="content" tabIndex={-1} className="relative flex min-h-0 flex-1 flex-col bg-sheet outline-none">
          {children}
        </main>
      ) : (
        <main id="content" tabIndex={-1} className="relative min-h-0 flex-1 overflow-y-auto bg-sheet px-4 py-4 outline-none">
          <div className={wide ? 'mx-auto max-w-[40rem]' : undefined}>{children}</div>
        </main>
      )}
    </>
  )
}
