import { useState, type FormEvent } from 'react'
import { keepPreviousData, useInfiniteQuery, useMutation } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { EllipsisVertical, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@ui/button'
import { ConfirmDialog } from '@ui/confirm-dialog'
import { Dialog, DialogFooter } from '@ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@ui/dropdown-menu'
import { Field } from '@ui/field'
import { Input, SearchInput } from '@ui/input'
import { formatAgo } from '@ui/lib/format'
import { LoadingNote, Skeleton } from '@ui/skeleton'
import { EmptyState, ErrorState } from '@ui/states'
import { api } from '@/api/client'
import { chat, useChat } from '../chat'
import { ViewPage } from '../header'
import { CONVERSATIONS, queryClient, useConfig } from '../query'
import { openConversation, startNew } from '../workspace'

type Item = Schema<'ConversationOut'>
const PAGE = 30
const refresh = () => queryClient.invalidateQueries({ queryKey: CONVERSATIONS })

export default function ConversationsView() {
  const [search, setSearch] = useState('')
  const [renaming, setRenaming] = useState<Item | null>(null)
  const [deleting, setDeleting] = useState<Item | null>(null)
  const list = useInfiniteQuery({
    queryKey: [...CONVERSATIONS, search],
    queryFn: ({ pageParam, signal }) =>
      api.get<Schema<'Page_ConversationOut_'>>('/conversations', { query: { limit: PAGE, offset: pageParam, search }, signal }),
    initialPageParam: 0,
    getNextPageParam: (page) => (page.offset + page.items.length < page.total ? page.offset + PAGE : undefined),
    placeholderData: keepPreviousData,
  })
  const days = useConfig().data?.conversation_retention_days
  const items = list.data?.pages.flatMap((page) => page.items) ?? []

  async function remove(item: Item) {
    await api.delete(`/conversations/${item.id}`)
    if (chat.get().conversationId === item.id) chat.startNew()
    toast.success('Conversation deleted')
    void refresh()
  }

  return (
    <ViewPage title="Conversations">
      {(items.length > 0 || search) && (
        <SearchInput label="Search conversations" placeholder="Search titles and messages" value={search} onSearch={setSearch} className="mb-3" />
      )}
      {list.isPending && <Loading />}
      {list.isError && items.length === 0 && (
        <ErrorState
          title="Your conversations could not be loaded"
          error={list.error}
          onRetry={() => void list.refetch()}
          retrying={list.isFetching}
        />
      )}
      {list.isSuccess && items.length === 0 && <Nothing search={search} />}
      {days && <p className="mb-2 text-xs text-muted">Your server deletes a conversation {days === 1 ? 'one day' : `${days} days`} after you last used it.</p>}
      <ul className="-mx-1.5">
        {items.map((item) => (
          <Row key={item.id} item={item} onRename={() => setRenaming(item)} onDelete={() => setDeleting(item)} />
        ))}
      </ul>
      {list.hasNextPage && (
        <Button className="mt-3 w-full" pending={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
          Show more
        </Button>
      )}
      {renaming && <RenameDialog item={renaming} onClose={() => setRenaming(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this conversation?"
        description={
          <>
            “{deleting?.title}” is removed from your server with all its messages. This cannot be undone.
          </>
        }
        confirmLabel="Delete"
        onConfirm={() => remove(deleting!)}
      />
    </ViewPage>
  )
}

function Row({ item, onRename, onDelete }: { item: Item; onRename: () => void; onDelete: () => void }) {
  const open = useChat().conversationId === item.id
  return (
    <li className="flex items-center rounded-control hover:bg-sunken">
      <button
        type="button"
        aria-current={open || undefined}
        onClick={() => openConversation(item.id)}
        className="min-w-0 flex-1 rounded-control px-1.5 py-2 text-left focus-visible:-outline-offset-2"
      >
        <span className="block truncate text-sm font-medium">{item.title}</span>
        <span className="block text-xs text-muted">{open ? 'Open now' : formatAgo(item.updated_at)}</span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="focus-visible:-outline-offset-2" aria-label={`Rename or delete ${item.title}`}>
            <EllipsisVertical aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40">
          <DropdownMenuItem icon={Pencil} onSelect={onRename}>
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem icon={Trash2} tone="danger" onSelect={onDelete}>
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}

function RenameDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const [problem, setProblem] = useState<string>()
  const save = useMutation({
    mutationFn: (title: string) => api.patch<Item>(`/conversations/${item.id}`, { title }),
    onSuccess: ({ id, title }) => {
      if (chat.get().conversationId === id) chat.renamed(title)
      toast.success('Conversation renamed')
      void refresh()
      onClose()
    },
    onError: (error) => setProblem(error.message),
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const title = (new FormData(event.currentTarget).get('title') as string).trim()
    if (title) save.mutate(title)
    else setProblem('Enter a name.')
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title="Rename conversation">
      <form onSubmit={submit} noValidate className="space-y-4">
        <Field label="Name" error={problem}>
          {(control) => <Input {...control} name="title" defaultValue={item.title} maxLength={200} onFocus={(event) => event.target.select()} />}
        </Field>
        <DialogFooter>
          <Button type="submit" variant="primary" pending={save.isPending}>
            Rename
          </Button>
          <Button onClick={onClose}>Cancel</Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

function Nothing({ search }: { search: string }) {
  if (search) return <EmptyState title={`Nothing found for “${search}”`}>The search looks in titles and messages.</EmptyState>
  return (
    <EmptyState title="No conversations yet" action={<Button onClick={startNew}>Ask a question</Button>}>
      Every question you ask is kept here, on your own server, until you delete it.
    </EmptyState>
  )
}

function Loading() {
  return (
    <div className="space-y-5 pt-2">
      <LoadingNote>Loading your conversations</LoadingNote>
      {['w-4/5', 'w-3/5', 'w-2/3', 'w-1/2'].map((width) => (
        <Skeleton key={width} className={width} />
      ))}
    </div>
  )
}
