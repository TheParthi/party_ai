/**
 * The bar at the top of the screen: a pill, a menu in its place, or a card below it. Its window is always as large as
 * what is drawn here (`use-fit.ts`), and an ordinary one: whoever sees the screen sees it.
 */
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { useSession } from '@/api/session'
import { setOwnTheme } from '@/api/theme'
import { chat, useChat } from '@/panel/chat'
import { Toasts } from '@/panel/panel'
import { useMeeting } from '@/panel/meeting/store'
import { useConfig } from '@/panel/query'
import { useWorkspace } from '@/panel/workspace'
import { isBrowserKey } from '~/keys'
import { native, onIntent } from '~/native'
import { useSettings } from '~/settings'
import { isBusy, takeBarIntent, takeOutsideIntent } from './actions'
import { Answer } from './answer'
import { KeysProvider } from './caps'
import { Listen } from './listen'
import { Menu } from './menu'
import { showOpacity } from './opacity'
import { Pill } from './pill'
import { SignInCard, UnreachableCard } from './sign-in-card'
import { getBar, openCard, openTab, resetBar, useBar } from './store'
import { useFit } from './use-fit'
import './overlay.css'

export function Overlay() {
  const session = useSession()
  const { opacity, barTheme } = useSettings()
  const box = useFit()
  const { card, tucked } = useBar()
  const hasRoom = session.status === 'signed-out' || session.status === 'unreachable' || (card !== null && !tucked)
  useEffect(() => showOpacity(opacity), [opacity])
  useEffect(() => setOwnTheme(barTheme), [barTheme])
  useKeys()
  return (
    <KeysProvider>
      <div ref={box} className="fit">
        {session.status === 'restoring' && (
          <p role="status" className="glass pill pr-5! pl-4! text-[15px] font-semibold">
            <span aria-hidden className="light" data-is="busy" />
            Opening QuickAssist
          </p>
        )}
        {session.status === 'unreachable' && <UnreachableCard error={session.error} />}
        {session.status === 'signed-out' && <SignInCard key={session.reason} expired={session.reason === 'expired'} />}
        {session.status === 'signed-in' && <SignedIn key={session.user.id} />}
      </div>
      {/* At the top it would cover the tabs, and without a card the pill. */}
      {hasRoom && <Toasts position="bottom-center" />}
    </KeysProvider>
  )
}

function SignedIn() {
  const { card, tab, tucked } = useBar()
  useConfig()
  // It belonged to what was open before, and would lie over what is open now.
  useEffect(() => () => void toast.dismiss(), [card, tab, tucked])
  useAnswers()
  useMeetingEnd()
  useEffect(() => onIntent(takeOutsideIntent, takeBarIntent), [])
  // The next person starts with the pill.
  useEffect(() => resetBar, [])
  if (card === 'menu' && !tucked) return <Menu />
  return (
    <>
      <Pill />
      {!tucked && card === 'answer' && <Answer />}
      {!tucked && card === 'listen' && <Listen />}
    </>
  )
}

/** An answer that starts is shown, and the keys that belong to it are taken only for so long. */
function useAnswers() {
  const { activity } = useChat()
  const { pictures } = useWorkspace()
  const { card, tucked } = useBar()
  const hearing = useMeeting().status !== 'off'
  const reading = !tucked && (card === 'answer' || card === 'listen')
  const writing = activity === 'waiting' || activity === 'streaming'
  const waiting = !writing && pictures.some(({ isSent }) => !isSent)
  useEffect(() => {
    if (activity === 'waiting' && getBar().card !== 'answer') openCard('answer')
  }, [activity])
  useEffect(() => {
    void native.panelState({ writing, waiting, reading, hearing })
  }, [writing, waiting, reading, hearing])
  // Signed out: nothing of it has a use.
  useEffect(() => () => void native.panelState({ writing: false, waiting: false, reading: false, hearing: false }), [])
}

/** Listening that broke off says why, also when the bar was small. */
function useMeetingEnd() {
  const { status, problem } = useMeeting()
  const before = useRef(status)
  useEffect(() => {
    if (status === 'off' && before.current !== 'off') openCard(problem || getBar().card === 'listen' ? 'listen' : getBar().card)
    before.current = status
  }, [status, problem])
}

function useKeys() {
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (import.meta.env.PROD && isBrowserKey(event)) return event.preventDefault()
      // Menus and dialogs mark the key as used; an input method uses it to cancel a word.
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || document.querySelector('[role=dialog],[role=alertdialog]')) return
      const { card, tab, page } = getBar()
      if (card === 'answer' && isBusy()) return chat.stop()
      if (card === 'menu' && page) return openTab(tab)
      if (card) openCard(null)
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [])
}
