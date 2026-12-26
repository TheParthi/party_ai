/**
 * The answer in a box under the selected text. The box grows for programs. Closing it stops an answer that is being
 * written; hiding it does not, and the same keys bring it back.
 */
import { button, CLOSE_ICON, createLayer, icon, MARK_ICON, raise } from '@/shared/layer'
import type { Rect } from '@/shared/geometry'
import type { SelectedText, SelectionAction } from '@/shared/intents'
import { withFormulas } from '@/shared/math'
import { ANSWER_PORT, type AnswerEvent, type ContentMessage, type PlansReply, type Reply } from '~/shared/messages'
import { NO_TEXT_IN_PDF } from '~/shared/page'
import { GAP, LEAST_HEIGHT, place, type Anchor } from './anchor'
import type { Formulas } from './formulas'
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
const BIGGER_ICON = icon('<path d="M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7"/>')
const SMALLER_ICON = icon('<path d="M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7"/>')
const CROP_ICON = icon('<path d="M6 2v14a2 2 0 0 0 2 2h14M18 22V8a2 2 0 0 0-2-2H2"/>')
/** Milliseconds. Chrome puts a service worker to sleep after 30 seconds without news. */
const KEEP_AWAKE = 20_000
/** Milliseconds. How often the plan is looked at again once somebody has gone to buy one, and at most otherwise. */
const LOOK_AGAIN = 5_000
const NOT_SOONER = 1_500
/** Pixels that show enough of an answer. The side of the text with that much room is chosen before anything is written. */
const USUAL_HEIGHT = { text: 260, program: 420 }

const CSS = `
  .box { position: fixed; display: flex; flex-direction: column; width: min(460px, var(--across, 100vw), calc(100vw - 16px)); max-height: min(560px, var(--room), calc(100vh - 16px));
    border-radius: 14px; background: var(--sheet); color: var(--ink); border: 1px solid var(--edge);
    box-shadow: 0 1px 2px rgb(0 0 0 / .1), 0 16px 40px -8px rgb(0 0 0 / .4); animation: in .14s ease-out; }
  .box.big { width: min(760px, var(--across, 100vw), calc(100vw - 16px)); max-height: min(720px, var(--room), calc(100vh - 16px)); }
  .box.full { width: min(760px, calc(100vw - 32px)); max-height: min(var(--room), calc(100vh - 32px)); }
  .box.big.full { width: min(1080px, calc(100vw - 32px)); }
  .head, .foot { display: flex; align-items: center; gap: 4px; padding: 6px 6px 6px 14px; flex: none; }
  .head { border-bottom: 1px solid var(--rule); cursor: grab; touch-action: none; user-select: none; }
  .head:active { cursor: grabbing; }
  .head h2 { flex: 1; margin: 0; font-weight: 600; }
  .foot { padding: 6px; border-top: 1px solid var(--rule); }
  .foot:empty { display: none; }
  .foot button { font-weight: 500; }
  .body { overflow: auto; scrollbar-gutter: stable; padding: 12px 4px 12px 14px; overscroll-behavior: contain; outline-offset: -2px; }
  .body, .body :where(:not(math, math *)) { font-weight: 400; font-size: 15px; line-height: 1.55; overflow-wrap: anywhere; user-select: text; }
  .body > * + *, li > * + *, blockquote > * + * { margin-top: 10px; }
  .body :is(p, h3, h4, ul, ol, li, blockquote, pre, table) { margin-block: 0; }
  .body > * + :is(p, h3, h4, ul, ol, blockquote) { margin-top: 10px; }
  .body :is(h3, h4, strong, strong *, th) { font-weight: 650; }
  .body h3 { font-size: 16px; }
  .body em { font-style: italic; }
  .body :is(ul, ol) { padding-left: 22px; }
  .body li + li { margin-top: 4px; }
  .body blockquote { margin-inline: 0; padding: 8px 12px; border-radius: 8px; background: var(--sunken); }
  .body a { color: inherit; text-decoration: underline; }
  .body hr { border: 0; border-top: 1px solid var(--rule); }
  .body code, .body code * { font: 400 13.5px/1.55 ui-monospace, "Cascadia Code", Consolas, monospace; font-variant-ligatures: none; }
  .body :not(pre) > code { padding: 1px 5px; border-radius: 4px; background: var(--sunken); }
  .code { border-radius: 8px; background: var(--sunken); }
  .code-head { display: flex; align-items: center; justify-content: space-between; padding: 2px 2px 2px 12px; color: var(--muted);
    border-bottom: 1px solid var(--rule); font-size: 13px !important; }
  .code pre { overflow-x: auto; padding: 10px 12px; }
  .code pre * { white-space: pre; overflow-wrap: normal; }
  .table { overflow-x: auto; }
  .table table { border-collapse: collapse; }
  .table * { overflow-wrap: break-word; }
  .table :is(th, td) { padding: 5px 10px; border: 1px solid var(--edge); text-align: left; }
  .formula { overflow: auto hidden; padding: 2px 0; }
  .body .katex { font-size: 16.5px; }
  .hljs-comment { color: var(--muted); font-style: italic; }
  :is(.hljs-keyword, .hljs-built_in, .hljs-type) { font-weight: 600 !important; }
  :is(.hljs-string, .hljs-regexp) { color: var(--code-text); }
  :is(.hljs-number, .hljs-literal, .hljs-attr) { color: var(--code-value); }
  .note { color: var(--muted); }
  .problem { color: var(--danger); }
  .body .plans { list-style: none; padding: 0; border-bottom: 1px solid var(--rule); }
  .body .plans li { display: grid; grid-template-columns: 1fr auto; gap: 2px 12px; align-items: center; margin: 0; padding: 10px 0; border-top: 1px solid var(--rule); }
  .body .plans button { grid-row: span 2; font-weight: 600; font-size: 14px; }
  .body .plans button:not(.main) { border: 1px solid var(--control); }
  .plan-contents { grid-column: 1; color: var(--muted); font-size: 14px !important; }
  .wait::after { content: ''; display: inline-block; width: 8px; height: 8px; margin-left: 8px; border-radius: 50%; background: light-dark(#1b6e3c, #4fcf80); animation: pulse 1s ease-in-out infinite alternate; }
  @keyframes in { from { opacity: 0; transform: translateY(4px) } }
  @keyframes pulse { from { opacity: .25 } }
  @media (prefers-reduced-motion: reduce) { .box, .wait::after { animation: none } }`

type Open = { close: () => void; stop: () => void; toggle: () => void; isHidden: () => boolean }
let open: Open | null = null

/** A `picture` is the one that was just captured. The background has it, and the page does not. */
type Request = { action: Action; selection: SelectedText } | 'picture'

export function showAnswer(action: Action, selection: SelectedText, anchor: Anchor) {
  const nothing = document.contentType === 'application/pdf' ? NO_TEXT_IN_PDF : 'Select some text on the page first.'
  show({ action, selection }, anchor, selection.text ? '' : nothing, window.getSelection()?.anchorNode ?? document.activeElement)
}

/** `from` is where the user is: a dialog of the page around it decides where the box goes, see raise(). */
function show(request: Request, anchor: Anchor, problem: string, from: Node | null = document.activeElement) {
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
  let isFull = false
  let hasAskedForFormulas = false
  /** The line under the answer once it is finished: how it ended. */
  let extra: HTMLElement | null = null
  let scrolled = 0
  let lower: () => void = () => undefined
  let port: chrome.runtime.Port | null = null
  let timer = 0
  /** Ends the looking for a plan that covers this answer. */
  let leavePlans: () => void = () => undefined
  const isProgram = action === 'SOLVE' || action === 'DEBUG'
  const position = () => {
    if (moved || hidden) return
    if (!isFull) return place(box, anchor, isProgram ? USUAL_HEIGHT.program : USUAL_HEIGHT.text)
    box.style.setProperty('--room', '100vh')
    box.style.left = `${(innerWidth - box.offsetWidth) / 2}px`
    box.style.top = `${(innerHeight - box.offsetHeight) / 2}px`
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
    if (isProgram || text.includes('```')) box.classList.add('big')
    const { quickassistFormulas: formulas } = globalThis as { quickassistFormulas?: Formulas }
    body.replaceChildren(...drawMarkdown(text, { copy: (code) => copyButton(() => code, 'Copy the code'), formulas }), ...(extra ? [extra] : []))
    position()
    if (formulas || hasAskedForFormulas || !withFormulas(text)) return
    hasAskedForFormulas = true
    void tell({ type: 'load-formulas' }).then(() => {
      if (open === me && text) frame ||= requestAnimationFrame(paint)
    })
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
  const capture = () => {
    close()
    void tell({ type: 'command', command: 'capture-region' })
  }

  /** The answer is complete, was stopped, or failed. */
  function finish(line: HTMLElement | null, conversation: string | null, retry: boolean) {
    disconnect()
    cancelAnimationFrame(frame)
    extra = line
    if (text) paint()
    else body.replaceChildren(...(line ? [line] : []))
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
      if (event.help === 'plans') void offerPlans()
    }
  }
  const readPlans = async () => {
    const reply = (await tell({ type: 'read-plans', kind: isPicture ? 'IMAGE' : 'TEXT' })) as PlansReply | Reply | undefined
    return reply?.ok && 'plans' in reply ? reply : null
  }
  async function openPlans(plan?: string) {
    const reply = (await tell({ type: 'open-plans', plan })) as Reply | undefined
    if (reply?.ok) return
    body.querySelector('.plans-problem')?.remove()
    const line = say('The plans could not be opened. Try again.', 'problem plans-problem')
    body.append(line)
    position()
  }
  /** The plans in place of the answer. Whoever comes back with one gets the answer without asking again. */
  async function offerPlans() {
    let isBuying = false
    let looked = Date.now()
    let isLooking = false
    const look = async () => {
      if (document.hidden || hidden || isLooking || Date.now() - looked < NOT_SOONER) return
      isLooking = true
      const found = await readPlans()
      isLooking = false
      looked = Date.now()
      if (found?.isCovered && watching) ask()
    }
    let watching = true
    const often = window.setInterval(() => isBuying && void look(), LOOK_AGAIN)
    const now = () => void look()
    window.addEventListener('focus', now)
    document.addEventListener('visibilitychange', now)
    leavePlans = () => {
      watching = false
      clearInterval(often)
      window.removeEventListener('focus', now)
      document.removeEventListener('visibilitychange', now)
      leavePlans = () => undefined
    }
    const buy = (plan?: string) => {
      isBuying = true
      void openPlans(plan)
    }
    const found = await readPlans()
    if (!watching) return
    // Nothing to buy: the message above says when the plan starts anew.
    if (found && !found.plans.length) return
    if (!found) return foot.prepend(button('See plans', { className: 'main', onClick: () => buy() }))
    const list = document.createElement('ul')
    list.className = 'plans'
    list.setAttribute('aria-label', 'Plans')
    list.append(
      ...found.plans.map((plan) => {
        const row = document.createElement('li')
        const name = document.createElement('strong')
        name.textContent = `${plan.name}, ${plan.price}`
        const contents = document.createElement('span')
        contents.className = 'plan-contents'
        contents.textContent = plan.contents
        row.append(name, button(found.verb, { label: `${found.verb} ${plan.name}`, className: plan.isRecommended ? 'main' : undefined, onClick: () => buy(plan.id) }), contents)
        return row
      }),
    )
    body.append(list)
    position()
  }
  function stop() {
    if (port) finish(say('Stopped before the end.', 'note'), null, true)
  }
  function ask() {
    leavePlans()
    text = ''
    extra = null
    body.replaceChildren(say(isPicture ? 'Reading the picture' : 'Writing', 'note wait'))
    foot.replaceChildren(button(`${STOP_ICON}Stop`, { onClick: stop }))
    if (problem) {
      finish(say(problem, 'note'), null, false)
      // What cannot be selected can still be shown: a PDF, a picture, the text in an editor.
      if (!isPicture) foot.append(button(`${CROP_ICON}Capture part of the page`, { onClick: capture }))
      return
    }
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
    leavePlans()
    cancelAnimationFrame(frame)
    lower()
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
  mark.style.display = 'flex'
  const size = button(BIGGER_ICON, {
    label: 'Make bigger',
    className: 'icon',
    onClick: () => {
      isFull = !isFull
      moved = false
      box.classList.toggle('full', isFull)
      size.innerHTML = isFull ? SMALLER_ICON : BIGGER_ICON
      size.title = isFull ? 'Make smaller' : 'Make bigger'
      size.setAttribute('aria-label', size.title)
      position()
    },
  })
  head.append(mark, title, size, button(CLOSE_ICON, { label: 'Close', className: 'icon', onClick: close }))
  head.addEventListener('pointerdown', (event) => {
    if ((event.target as Element).closest('button')) return
    const { left, top } = box.getBoundingClientRect()
    const [x, y] = [event.clientX - left, event.clientY - top]
    head.setPointerCapture(event.pointerId)
    const move = ({ clientX, clientY }: PointerEvent) => {
      moved = true
      const down = Math.min(Math.max(GAP, clientY - y), innerHeight - 48)
      box.style.left = `${Math.min(Math.max(GAP - box.offsetWidth / 2, clientX - x), innerWidth - box.offsetWidth / 2)}px`
      box.style.top = `${down}px`
      // Moved up, it gets the room that it did not have under the text.
      box.style.setProperty('--room', `${Math.max(LEAST_HEIGHT, innerHeight - down - GAP)}px`)
    }
    head.addEventListener('pointermove', move)
    head.addEventListener('lostpointercapture', () => head.removeEventListener('pointermove', move), { once: true })
  })
  // Neither the page nor the bar for selected text hears what happens in the box.
  for (const type of ['mouseup', 'mousedown', 'click', 'keydown', 'keyup', 'pointerdown']) host.addEventListener(type, (event) => event.stopPropagation())
  window.addEventListener('keydown', onKeyDown, true)
  document.addEventListener('scroll', position, { passive: true, capture: true })
  window.addEventListener('resize', position)
  body.addEventListener('scroll', () => (scrolled = body.scrollTop), { passive: true })
  open = me
  // Out of a dialog that the page closed, the box keeps its place in the answer.
  lower = raise(host, from, () => {
    body.scrollTop = scrolled
    position()
  })
  ask()
  position()
}
showAnswer.stop = () => open?.stop()
showAnswer.toggle = () => open?.toggle()
showAnswer.close = () => open?.close()
showAnswer.isOpen = () => open !== null && !open.isHidden()

/** `rect` is the area that was drawn. The box moves with the page, as the area does. */
function answerPicture({ x, y, width, height }: Rect, problem: string) {
  const [left, top] = [x + scrollX, y + scrollY]
  show('picture', () => ({ left: left - scrollX, right: left - scrollX + width, top: top - scrollY, bottom: top - scrollY + height }), problem)
}

// The background injects this file again for every picture that is answered on the page. The first copy keeps the box
// that is open, so only it may stay in charge: a second copy would neither close that box nor reach it with the keys.
const scope = globalThis as { quickassistAnswer?: typeof showAnswer; quickassistAnswerPicture?: typeof answerPicture }
if (!scope.quickassistAnswer) Object.assign(scope, { quickassistAnswer: showAnswer, quickassistAnswerPicture: answerPicture })
