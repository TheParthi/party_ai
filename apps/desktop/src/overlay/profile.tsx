import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { ChevronRight, ImageOff, LogOut, PanelsTopLeft, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@ui/button'
import { ConfirmDialog } from '@ui/confirm-dialog'
import { api } from '@/api/client'
import { signOut, useCurrentUser } from '@/api/session'
import { chat } from '@/panel/chat'
import { CONVERSATIONS, queryClient } from '@/panel/query'
import { ServerAddress } from '@/panel/views/server-address'
import { native, tellSaved } from '~/native'
import { RowText } from './menu'
import { openCard } from './store'

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => [...part][0]!.toUpperCase())
    .filter((_, index, all) => index === 0 || index === all.length - 1)
    .join('')

export function Profile() {
  const user = useCurrentUser()
  const leaving = useMutation({ mutationFn: signOut, onError: (error) => toast.error(error.message) })
  const [asking, setAsking] = useState<'conversations' | 'pictures' | null>(null)

  async function remove() {
    if (asking === 'pictures') {
      await chat.deleteImage()
      queryClient.removeQueries({ queryKey: ['image'] })
      return void toast.success('All kept pictures deleted')
    }
    await api.delete('/conversations')
    chat.startNew()
    void queryClient.invalidateQueries({ queryKey: CONVERSATIONS })
    tellSaved()
    toast.success('All conversations deleted')
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 py-1">
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-signal text-base font-semibold text-signal-ink">
          {initials(user.full_name)}
        </span>
        <p className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-base font-semibold">{user.full_name}</span>
          <span className="block truncate text-sm text-muted" title={user.email}>
            {user.email}
          </span>
        </p>
        <Button size="sm" pending={leaving.isPending} onClick={() => leaving.mutate()}>
          {!leaving.isPending && <LogOut aria-hidden />}
          Sign out
        </Button>
      </div>
      <div className="list">
        <button type="button" className="row" onClick={() => (openCard(null), void native.expandPanel(null))}>
          <span className="tile">
            <PanelsTopLeft aria-hidden />
          </span>
          <RowText title="Open the full window">Earlier conversations, models and all settings</RowText>
          <ChevronRight aria-hidden className="size-4" />
        </button>
        <button type="button" className="row" onClick={() => setAsking('pictures')}>
          <span className="tile">
            <ImageOff aria-hidden />
          </span>
          <RowText title="Delete all kept pictures">Your conversations stay</RowText>
        </button>
        <button type="button" className="row" onClick={() => setAsking('conversations')}>
          <span className="tile">
            <Trash2 aria-hidden />
          </span>
          <RowText title="Delete all conversations">Questions and answers, from your server too</RowText>
        </button>
      </div>
      <div className="pt-1">
        <ServerAddress hint="Changing the server signs you out." />
      </div>
      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
        title={asking === 'pictures' ? 'Delete all kept pictures?' : 'Delete all conversations?'}
        description={asking === 'pictures' ? 'They are removed from your server. This cannot be undone.' : 'All your questions and answers are removed from your server. This cannot be undone.'}
        confirmLabel="Delete all"
        onConfirm={remove}
      />
    </div>
  )
}
