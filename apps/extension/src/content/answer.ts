/**
 * The answer in a box under the selected text. The box grows for programs. Closing it stops an answer that is being
 * written; hiding it does not, and the same keys bring it back.
 */
import { button, CLOSE_ICON, createLayer, icon, MARK_ICON } from '@/shared/layer'
import type { Rect } from '@/shared/geometry'
import type { SelectedText, SelectionAction } from '@/shared/intents'
import { ANSWER_PORT, type AnswerEvent, type ContentMessage, type Reply } from '~/shared/messages'
import { place, type Anchor } from './anchor'
import { drawMarkdown } from './markdown'

type Action = Exclude<SelectionAction, 'ASK'>
const TITLES: Record<Action, string> = {
  ANSWER: 'Answer',
  EXPLAIN: 'Explanation',
  SUMMARIZE: 'Summary',
  REWRITE: 'Rewritten text',
  TRANSLATE: 'Translation',
  SOLVE: 'Program',
  DEBUG: 'Problem in the code',
}
const COPY_ICON = icon('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>')
const PANEL_ICON = icon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>')
const STOP_ICON = icon('<rect x="6" y="6" width="12" height="12" rx="1"/>')
/** Milliseconds. Chrome puts a service worker to sleep after 30 seconds without news. */
const KEEP_AWAKE = 20_000
/** Pixels an answer needs at least. The side of the text with that much room is chosen before anything is written. */
const USUAL_HEIGHT = 300

const CSS = `
  .box { position: fixed; display: flex; flex-direction: column; width: min(460px, calc(100vw - 16px)); max-height: min(440px, var(--room), calc(100vh - 16px));
    border-radius: 14px; background: light-dark(#fff, #212121); color: light-dark(#1c1c1b, #f0f0f0); border: 1px solid light-dark(#dcdcda, #4a4a4a);
    box-shadow: 0 1px 2px rgb(0 0 0 / .1), 0 16px 40px -8px rgb(0 0 0 / .4); animation: in .14s ease-out; }
  .box.big { width: min(760px, calc(100vw - 16px)); max-height: min(720px, var(--room), calc(100vh - 16px)); }
  .head, .foot { display: flex; align-items: center; gap: 4px; padding: 6px 6px 6px 12px; flex: none; }
  .head { border-bottom: 1px solid light-dark(#dcdcda, #383838); cursor: grab; touch-action: none; user-select: none; }
  .head:active { cursor: grabbing; }
  .head h2 { flex: 1; margin: 0; font-weight: 600; }
  .foot { padding: 6px; border-top: 1px solid light-dark(#dcdcda, #383838); }
  .foot:empty { display: none; }
  .foot button { font-weight: 500; }
  .body { overflow: auto; padding: 12px 14px; overscroll-behavior: contain; outline-offset: -2px; }
  .body, .body * { font-weight: 400; font-size: 15px; line-height: 1.55; overflow-wrap: anywhere; user-select: text; }
  .body > * + *, li > * + *, blockquote > * + * { margin-top: 10px; }
  .body :is(p, h3, h4, ul, ol, li, blockquote, pre, table) { margin-block: 0; }
  .body > * + :is(p, h3, h4, ul, ol, blockquote) { margin-top: 10px; }
  .body :is(h3, h4, strong, strong *, th) { font-weight: 650; }
  .body h3 { font-size: 16px; }
  .body em { font-style: italic; }
  .body :is(ul, ol) { padding-left: 22px; }
  .body li + li { margin-top: 4px; }
  .body blockquote { margin-inline: 0; padding: 8px 12px; border-radius: 8px; background: light-dark(#f3f3f2, #2b2b2b); }
  .body a { color: inherit; text-decoration: underline; }
  .body hr { border: 0; border-top: 1px solid light-dark(#dcdcda, #383838); }
  .body code, .body code * { font: 400 13.5px/1.55 ui-monospace, "Cascadia Code", Consolas, monospace; font-variant-ligatures: none; }
  .body :not(pre) > code { padding: 1px 5px; border-radius: 4px; background: light-dark(#f3f3f2, #2b2b2b); }
  .code { border-radius: 8px; background: light-dark(#f3f3f2, #2b2b2b); }
  .code-head { display: flex; align-items: center; justify-content: space-between; padding: 2px 2px 2px 12px; color: light-dark(#5c5c5a, #adadad);
    border-bottom: 1px solid light-dark(#dcdcda, #383838); font-size: 13px !important; }
  .code pre { overflow-x: auto; padding: 10px 12px; }
  .code pre * { white-space: pre; overflow-wrap: normal; }
  .table { overflow-x: auto; }
  .table table { border-collapse: collapse; }
  .table :is(th, td) { padding: 5px 10px; border: 1px solid light-dark(#dcdcda, #4a4a4a); text-align: left; }
  .hljs-comment { color: light-dark(#5c5c5a, #adadad); font-style: italic; }
  :is(.hljs-keyword, .hljs-built_in, .hljs-type) { font-weight: 600 !important; }
  :is(.hljs-string, .hljs-regexp) { color: light-dark(#0b5a78, #8fcbe3); }
  :is(.hljs-number, .hljs-literal, .hljs-attr) { color: light-dark(#7a4a00, #f0c879); }
  .note { color: light-dark(#5c5c5a, #adadad); }
  .problem { color: light-dark(#b3261e, #ff9186); }
  .wait::after { content: ''; display: inline-block; width: 8px; height: 8px; margin-left: 8px; border-radius: 50%; background: light-dark(#d96f00, #ffc53d); animation: pulse 1s ease-in-out infinite alternate; }
  @keyframes in { from { opacity: 0; transform: translateY(4px) } }
  @keyframes pulse { from { opacity: .25 } }
  @media (prefers-reduced-motion: reduce) { .box, .wait::after { animation: none } }`

type Open = { close: () => void; stop: () => void; toggle: () => void; isHidden: () => boolean }
let open: Open | null = null

/** A `picture` is the one that was just captured. The background has it, and the page does not. */
type Request = { action: Action; selection: SelectedText } | 'picture'

export function showAnswer(action: Action, selection: SelectedText, anchor: Anchor) {
  show({ action, selection }, anchor, selection.text ? '' : 'Select some text on the page first.')
}

function show(request: Request, anchor: Anchor, problem: string) {
  const isPicture = request === 'picture'
  const action = isPicture ? 'ANSWER' : request.action
  const message: ContentMessage = isPicture ? { type: 'picture' } : { type: 'selection', ...request }
  open?.close()
  const { host, root } = createLayer(CSS)
  const box = document.createElement('div')
  box.className = 'box'
  box.setAttribute('role', 'dialog')
  box.setAttribute('aria-label', `Party: ${TITLES[action]}`)
  const head = document.createElement('div')
  head.className = 'head'
  const title = document.createElement('h2')
  title.textContent = TITLES[action]
  const body = document.createElement('div')
  body.className = 'body'
  body.tabIndex = 0
  const foot = document.createElement('div')
  foot.className = 'foot'
  box.append(head, body, foot)
  root.append(box)

  let text = ''
  let frame = 0
  let moved = false
  let hidden = false
  let port: chrome.runtime.Port | null = null
  let timer = 0
  const position = () => {
    if (!moved && !hidden) place(box, anchor, USUAL_HEIGHT)
  }
  const say = (words: string, className: string) => {
    const line = document.createElement('p')
    line.className = className
    line.textContent = words
    if (className !== 'note wait') line.setAttribute('role', 'alert')
    return line
  }
  const copyButton = (words: () => string, label?: string) => {
    const made = button(`${COPY_ICON}Copy`, {
      label,
      onClick: () =>
        void navigator.clipboard.writeText(words()).then(
          () => (made.lastChild!.textContent = 'Copied'),
          () => (made.lastChild!.textContent = 'Not allowed here'),
        ),
    })
    return made
  }
  const paint = () => {
    frame = 0
    // A program needs room for its lines.
    if (action === 'SOLVE' || action === 'DEBUG' || text.includes('```')) box.classList.add('big')
    body.replaceChildren(...drawMarkdown(text, (code) => copyButton(() => code, 'Copy the code')))
    position()
  }
  const disconnect = () => {
    clearInterval(timer)
    port?.disconnect()
    port = null
  }
  const tell = (message: ContentMessage) => (chrome.runtime.sendMessage(message) as Promise<unknown>).catch(() => undefined)
  const toPanel = () => {
    void tell(isPicture ? { type: 'open-picture' } : message)
    close()
  }

  /** The answer is complete, was stopped, or failed. */
  function finish(extra: HTMLElement | null, conversation: string | null, retry: boolean) {
    disconnect()
    cancelAnimationFrame(frame)
    if (text) paint()
    else body.replaceChildren()
    if (extra) body.append(extra)
    foot.replaceChildren()
    if (text) foot.append(copyButton(() => text, 'Copy the answer'))
    if (retry) foot.append(button('Try again', { onClick: ask }))
    if (conversation) {
      foot.append(
        button(`${PANEL_ICON}Continue in the panel`, {
          onClick: () => {
            void tell({ type: 'open-conversation', conversation })
            close()
          },
        }),
      )
    }
    position()
  }
  function receive(event: AnswerEvent) {
    if (event.type === 'text') {
      text += event.text
      frame ||= requestAnimationFrame(paint)
    } else if (event.type === 'done') {
      finish(event.cut ? say('The answer reached the longest length that is allowed.', 'note') : null, event.conversation, false)
    } else {
      finish(say(event.message, 'problem'), null, event.help !== 'sign-in')
      if (event.help === 'sign-in') foot.append(button('Sign in', { className: 'main', onClick: toPanel }))
      if (event.help === 'plans') foot.prepend(button('See plans', { className: 'main', onClick: seePlans }))
    }
  }
  async function seePlans() {
    const reply = (await tell({ type: 'open-plans' })) as Reply | undefined
    if (!reply?.ok) body.append(say('The plans could not be opened. Try again.', 'problem'))
  }
  function stop() {
    if (port) finish(say('Stopped before the end.', 'note'), null, true)
  }
  function ask() {
    text = ''
    body.replaceChildren(say(isPicture ? 'Reading the picture' : 'Writing', 'note wait'))
    foot.replaceChildren(button(`${STOP_ICON}Stop`, { onClick: stop }))
    if (problem) return finish(say(problem, 'note'), null, false)
    try {
      port = chrome.runtime.connect({ name: ANSWER_PORT })
    } catch {
      return finish(say('Party was updated. Reload this page to use it here.', 'note'), null, false)
    }
    port.onMessage.addListener(receive)
    port.onDisconnect.addListener(() => port && finish(say('The connection broke before the answer was complete.', 'problem'), null, true))
    port.postMessage(message)
    timer = window.setInterval(() => port?.postMessage({ type: 'awake' }), KEEP_AWAKE)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !hidden) close()
  }
  function close() {
    disconnect()
    cancelAnimationFrame(frame)
    host.remove()
    window.removeEventListener('keydown', onKeyDown, true)
    document.removeEventListener('scroll', position, true)
    window.removeEventListener('resize', position)
    if (open === me) open = null
  }
  function toggle() {
    hidden = !hidden
    if (hidden) return host.style.setProperty('display', 'none', 'important')
    host.style.setProperty('display', 'block', 'important')
    position()
  }
  const me: Open = { close, stop, toggle, isHidden: () => hidden }

  const mark = document.createElement('span')
  mark.innerHTML = MARK_ICON
  mark.style.cssText = 'display:flex;color:light-dark(#8f4a00,#ffc53d)'
  head.append(mark, title, button(CLOSE_ICON, { label: 'Close', className: 'icon', onClick: close }))
  head.addEventListener('pointerdown', (event) => {
    if ((event.target as Element).closest('button')) return
    const { left, top } = box.getBoundingClientRect()
    const [x, y] = [event.clientX - left, event.clientY - top]
    head.setPointerCapture(event.pointerId)
    const move = ({ clientX, clientY }: PointerEvent) => {
      moved = true
      box.style.left = `${Math.min(Math.max(8 - box.offsetWidth / 2, clientX - x), innerWidth - box.offsetWidth / 2)}px`
      box.style.top = `${Math.min(Math.max(8, clientY - y), innerHeight - 48)}px`
    }
    head.addEventListener('pointermove', move)
    head.addEventListener('lostpointercapture', () => head.removeEventListener('pointermove', move), { once: true })
  })
  // Neither the page nor the bar for selected text hears what happens in the box.
  for (const type of ['mouseup', 'mousedown', 'click', 'keydown', 'keyup', 'pointerdown']) host.addEventListener(type, (event) => event.stopPropagation())
  window.addEventListener('keydown', onKeyDown, true)
  document.addEventListener('scroll', position, { passive: true, capture: true })
  window.addEventListener('resize', position)
  open = me
  document.documentElement.append(host)
  ask()
  position()
}
showAnswer.stop = () => open?.stop()
showAnswer.toggle = () => open?.toggle()
showAnswer.isOpen = () => open !== null && !open.isHidden()

/** `rect` is the area that was drawn. The box moves with the page, as the area does. */
function answerPicture({ x, y, width, height }: Rect, problem: string) {
  const [left, top] = [x + scrollX, y + scrollY]
  show('picture', () => ({ left: left - scrollX, right: left - scrollX + width, top: top - scrollY, bottom: top - scrollY + height }), problem)
}

Object.assign(globalThis, { quickassistAnswer: showAnswer, quickassistAnswerPicture: answerPicture })
