import { useEffect, useRef, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { ArrowLeft, History, LogOut, Menu, Settings, SquarePen } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@ui/dropdown-menu'
import { signOut, useCurrentUser } from '@/api/session'
import { useChat, type ChatState } from './chat'
import { readQuestion } from './compose'
import { showChat, startNew, update } from './workspace'

const barClasses = 'flex min-h-12 shrink-0 items-center gap-1 px-2'

function titleOf({ title, messages, activity }: ChatState) {
  if (activity === 'loading') return 'Opening the conversation'
  const first = messages.find((message) => message.author === 'USER')
  return title ?? (first ? readQuestion(first.content).text : 'New conversation')
}

export function ChatHeader() {
  const chat = useChat()
  return (
    <header className={barClasses}>
      <h1 className="min-w-0 flex-1 truncate px-2 text-sm font-medium text-muted">{titleOf(chat)}</h1>
      <Button
        variant="ghost"
        size="icon"
        aria-label="New conversation"
        title="New conversation"
        disabled={chat.messages.length === 0 && chat.activity === 'idle' && !chat.error}
        onClick={startNew}
      >
        <SquarePen aria-hidden />
      </Button>
      <PanelMenu />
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
        <DropdownMenuItem icon={Settings} onSelect={() => update({ view: 'settings' })}>
          Settings
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Coming later</DropdownMenuLabel>
        <DropdownMenuItem disabled>Meetings</DropdownMenuItem>
        <DropdownMenuItem disabled>Resume</DropdownMenuItem>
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
export function ViewPage({ title, children }: { title: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <>
      <header className={barClasses}>
        <Button variant="ghost" size="icon" aria-label="Back to the conversation" title="Back to the conversation" onClick={showChat}>
          <ArrowLeft aria-hidden />
        </Button>
        <h1 ref={heading} tabIndex={-1} className="px-1 text-sm font-semibold outline-none">
          {title}
        </h1>
      </header>
      <main id="content" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto bg-sheet px-4 py-4 outline-none">
        {children}
      </main>
    </>
  )
}
