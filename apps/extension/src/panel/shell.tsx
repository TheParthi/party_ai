import { lazy, Suspense, useEffect } from 'react'
import { receiveIntents } from '@/shared/intents'
import { logError } from '@/shared/log'
import { chat } from './chat'
import { ComposerDock } from './composer/dock'
import { Conversation } from './conversation/conversation'
import { ChatHeader } from './header'
import { getWorkspace, showChat, takeIntent, useWorkspace } from './workspace'

const Conversations = lazy(() => import('./views/conversations'))
const Settings = lazy(() => import('./views/settings'))

export function Shell() {
  const { view } = useWorkspace()
  useIntents()
  useEscape()
  return (
    <div className="flex h-dvh flex-col">
      {view === 'chat' ? (
        <>
          <ChatHeader />
          <Conversation />
          <ComposerDock />
        </>
      ) : (
        <Suspense>{view === 'settings' ? <Settings /> : <Conversations />}</Suspense>
      )}
    </div>
  )
}

function useIntents() {
  useEffect(() => {
    let stop: () => void = () => undefined
    let gone = false
    chrome.windows
      .getCurrent()
      .then(({ id }) => {
        if (!gone && id !== undefined) stop = receiveIntents(id, takeIntent)
      })
      .catch((error) => logError('window', error))
    return () => {
      gone = true
      stop()
    }
  }, [])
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
      if (!writing && !waiting) window.close()
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [])
}
