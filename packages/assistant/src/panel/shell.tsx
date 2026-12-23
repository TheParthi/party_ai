import { lazy, Suspense, useEffect, type ComponentType, type ReactNode } from 'react'
import { platform } from '@platform'
import type { ExtraView } from '@/platform'
import { chat } from './chat'
import { ComposerDock } from './composer/dock'
import { Conversation } from './conversation/conversation'
import { ChatHeader } from './header'
import { getWorkspace, showChat, takeIntent, useWorkspace, type View } from './workspace'

const load = {
  conversations: () => import('./views/conversations'),
  models: () => import('./views/models'),
  usage: () => import('./views/usage'),
  settings: () => import('./views/settings'),
}
const VIEWS: Record<Exclude<View, 'chat'>, ComponentType | undefined> = {
  conversations: lazy(load.conversations),
  models: lazy(load.models),
  usage: lazy(load.usage),
  settings: lazy(load.settings),
  shortcuts: extra('shortcuts'),
  speech: extra('speech'),
}
function extra(id: ExtraView) {
  return platform.views.find((view) => view.id === id)?.Component
}

/** The whole of a narrow window. */
export function Shell({ above }: { above?: ReactNode }) {
  useShell()
  return (
    <div className="flex h-dvh flex-col">
      {above}
      <CurrentView />
    </div>
  )
}

/** What every frame around the views needs once. */
export function useShell() {
  useIntents()
  useEscape()
  // So that the first visit to a page does not show an empty one.
  useEffect(() => {
    const idle = requestIdleCallback(() => void Promise.all(Object.values(load).map((start) => start())).catch(() => undefined))
    return () => cancelIdleCallback(idle)
  }, [])
}

export function CurrentView() {
  const { view } = useWorkspace()
  if (view === 'chat') {
    return (
      <>
        <ChatHeader />
        <Conversation />
        <ComposerDock />
      </>
    )
  }
  const View = VIEWS[view]
  return <Suspense fallback={<div className="mt-12 flex-1 bg-sheet" />}>{View && <View />}</Suspense>
}

function useIntents() {
  useEffect(() => platform.receiveIntents(takeIntent), [])
}

function useEscape() {
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      // Menus and dialogs mark the key as used; an input method uses it to cancel a word.
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      const { view, draft, excerpt, code, errorText, scan, pictures } = getWorkspace()
      if (view !== 'chat') return showChat()
      const writing = chat.get().activity === 'waiting' || chat.get().activity === 'streaming'
      const waiting = draft.trim() || excerpt || code || errorText || scan || pictures.some(({ isSent }) => !isSent)
      if (!writing && !waiting) platform.close()
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [])
}
