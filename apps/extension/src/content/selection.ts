/**
 * The shortcuts on the page, and the bar under selected text. Both work only on sites the user has allowed. The bar is
 * off until the user turns it on, appears only for text that is worth asking about, and sends nothing by itself.
 */
import type { SelectionAction } from '@/shared/intents'
import { button, CLOSE_ICON, createLayer, icon, look, MARK_ICON, raise } from '@/shared/layer'
import { ON_SELECTION, type Command } from '~/shared/commands'
import { SETUP_CHANGED, STOP_ANSWER, TOGGLE_ANSWER, type ContentMessage, type FrameSelection, type PageSetup, type Place } from '~/shared/messages'
import { selectionInPage } from '~/shared/page'
import { anchorOf, place, type Anchor } from './anchor'
import type { showAnswer } from './answer'
import { followKeys } from './keys'

const MIN_CHARS = 3
const MAX_CHARS = 50_000

type Scope = { quickassistRun?: (action: SelectionAction, fallback?: string) => void; quickassistAnswer?: typeof showAnswer }
const scope = globalThis as Scope

let layer: ReturnType<typeof createLayer> | null = null
/** Ends the watching that raise() began for the bar. */
let lower: () => void = () => undefined
let anchor: Anchor | null = null
let setup: PageSetup = { ok: true, on: false, bar: false, keys: {}, theme: 'DARK' }
let dismissed = false
/** The text whose answer is on the page. The bar would cover it. */
let answering = ''

function isEditable(node: Node | null): boolean {
  const element = node instanceof Element ? node : node?.parentElement
  return Boolean(element?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) || document.designMode === 'on'
}

export function meaningfulSelection(): Selection | null {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null
  const text = selection.toString().trim()
  // One letter, or a row of dots, is a slip of the mouse rather than something to ask about.
  if (text.length < MIN_CHARS || !/[\p{L}\p{N}]/u.test(text)) return null
  return isEditable(selection.anchorNode) || isEditable(document.activeElement) ? null : selection
}

function hide() {
  lower()
  layer?.host.remove()
  layer = null
}

/** After an update of the extension this old script can no longer reach it, and a new one has taken its place. */
const isAlive = () => Boolean(chrome.runtime?.id)
const tell = (message: ContentMessage) => (chrome.runtime.sendMessage(message) as Promise<unknown>).catch(() => undefined)

function read(fallback = '') {
  const found = selectionInPage()
  return { ...found, text: (found.text || fallback).slice(0, MAX_CHARS) }
}

/** Shows the answer under the text. `fallback` is the text that Chrome's menu knows, for places a script cannot read. */
async function run(action: SelectionAction, fallback = '') {
  const selection = read(fallback)
  const at = anchorOf(window.getSelection(), isEditable(document.activeElement) ? document.activeElement : null)
  hide()
  if (action === 'ASK') return void tell({ type: 'selection', action, selection })
  answering = String(window.getSelection())
  await answer(action, selection, at)
}
async function answer(...request: Parameters<typeof showAnswer>) {
  if (!scope.quickassistAnswer) await tell({ type: 'load-answer' })
  scope.quickassistAnswer?.(...request)
}

const ICONS = {
  answer: icon('<path d="M20 6 9 17l-5-5"/>'),
  explain: icon('<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.800 1-2.300A7 7 0 0 0 12 2z"/>'),
  summarize: icon('<path d="M4 6h16M4 12h10M4 18h13"/>'),
  code: icon('<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>'),
  more: icon('<circle cx="12" cy="5" r=".6"/><circle cx="12" cy="12" r=".6"/><circle cx="12" cy="19" r=".6"/>'),
  translate: icon('<path d="m5 8 6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/>'),
  rewrite: icon('<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  problem: icon('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17v.01"/>'),
}
const CSS = `
  .bar { position: fixed; border-radius: 20px; animation: in .12s ease-out; }
  .bar button { border-radius: 16px; }
  .line { width: 1px; height: 20px; margin: 0 2px; background: var(--edge); }
  .menu { position: fixed; display: grid; padding: 4px; border-radius: 12px; background: var(--sheet); color: var(--ink);
    border: 1px solid var(--edge); box-shadow: 0 10px 28px -8px rgb(0 0 0 / .35); }
  .menu button { justify-content: flex-start; font-weight: 500; }
  @keyframes in { from { opacity: 0 } }
  @media (prefers-reduced-motion: reduce) { .bar { animation: none } }`

function show(selection: Selection) {
  hide()
  anchor = anchorOf(selection, null)
  layer = createLayer(CSS)
  const bar = document.createElement('div')
  bar.className = 'bar'
  bar.setAttribute('role', 'toolbar')
  bar.setAttribute('aria-label', 'Party')
  const line = document.createElement('span')
  line.className = 'line'
  const act = (action: SelectionAction) => ({ onClick: () => void run(action) })
  const more = button(ICONS.more, { label: 'More', className: 'icon', onClick: () => toggleMenu(more) })
  more.setAttribute('aria-expanded', 'false')
  bar.append(
    button(`${ICONS.answer}Answer`, { className: 'main', ...act('ANSWER') }),
    button(`${ICONS.explain}Explain`, act('EXPLAIN')),
    button(`${ICONS.summarize}Summarize`, act('SUMMARIZE')),
    button(`${ICONS.code}Code`, { label: 'Write a program for this', ...act('SOLVE') }),
    line,
    button(MARK_ICON, { label: 'Ask about this text in the panel', className: 'icon', ...act('ASK') }),
    more,
  )
  layer.root.append(bar)
  lower = raise(layer.host, selection.anchorNode)
  place(bar, anchor)
}

function toggleMenu(more: HTMLButtonElement) {
  const open = layer?.root.querySelector('.menu')
  more.setAttribute('aria-expanded', String(!open))
  if (!layer || open) return open?.remove()
  const menu = document.createElement('div')
  menu.className = 'menu'
  menu.setAttribute('role', 'group')
  menu.setAttribute('aria-label', 'More')
  const entry = (label: string, action: SelectionAction) => button(label, { onClick: () => void run(action) })
  menu.append(
    entry(`${ICONS.translate}Translate`, 'TRANSLATE'),
    entry(`${ICONS.rewrite}Rewrite`, 'REWRITE'),
    entry(`${ICONS.problem}Find the problem in this code`, 'DEBUG'),
    button(`${CLOSE_ICON}Hide until this page is reloaded`, {
      onClick: () => {
        dismissed = true
        hide()
      },
    }),
  )
  layer.root.append(menu)
  // Its right edge is that of the bar.
  const { top, bottom, right } = more.parentElement!.getBoundingClientRect()
  place(menu, () => ({ top, bottom, left: right - menu.offsetWidth, right }))
}

function update() {
  if (dismissed || !setup.on || !setup.bar || !isAlive()) return hide()
  const selection = meaningfulSelection()
  const isAnswered = scope.quickassistAnswer?.isOpen() && String(selection) === answering
  if (selection && !isAnswered) show(selection)
  else hide()
}

const isOurs = (event: Event) => layer !== null && event.composedPath().includes(layer.host)

const keysNow = () => (setup.on && isAlive() ? setup.keys : {})

function onCommand(command: Command) {
  const action = ON_SELECTION[command]
  if (action) return void run(action)
  if (command === 'toggle-answer') return scope.quickassistAnswer?.toggle()
  void tell({ type: 'command', command })
}

/** In a frame there is no room for an answer, so the text goes to the page around it. */
function onCommandInFrame(command: Command) {
  const action = command === 'ask-selection' ? 'ASK' : ON_SELECTION[command]
  const selection = read()
  if (!action || !selection.text) return void tell({ type: 'command', command })
  const field = isEditable(document.activeElement) ? document.activeElement : null
  const { left, right, top, bottom } = anchorOf(window.getSelection(), field)()
  void tell({ type: 'frame-selection', action, selection, place: window.parent === window.top ? { left, right, top, bottom } : null })
}
/** The frame with the keyboard is the one that the text comes from. */
function answerFrame({ action, selection, place }: FrameSelection) {
  const frame = document.activeElement
  if (action === 'ASK' || !frame) return
  hide()
  answering = ''
  void answer(action, selection, place && frame.matches('iframe, frame') ? anchorInFrame(frame, place) : anchorOf(null, frame))
}
const anchorInFrame = (frame: Element, inside: Place) => () => {
  const { left, top } = frame.getBoundingClientRect()
  return { left: left + inside.left, right: left + inside.right, top: top + inside.top, bottom: top + inside.bottom }
}

async function readSetup() {
  const reply = (await tell({ type: 'page-setup' })) as PageSetup | undefined
  if (reply?.ok) setup = reply
  look.quickassistTheme = setup.theme
  if (!setup.on || !setup.bar) hide()
}

function start() {
  scope.quickassistRun = (action, fallback) => void run(action, fallback)
  // The selection is final when the button or key is released; before that nothing is drawn or measured.
  document.addEventListener('mouseup', (event) => !isOurs(event) && setTimeout(update), { passive: true })
  document.addEventListener('keyup', (event) => (event.shiftKey || event.key === 'Shift') && !event.altKey && !event.ctrlKey && update(), { passive: true })
  document.addEventListener('mousedown', (event) => !isOurs(event) && hide(), { passive: true, capture: true })
  window.addEventListener('keydown', (event) => event.key === 'Escape' && hide(), { passive: true, capture: true })
  followKeys(keysNow, onCommand)
  const follow = () => {
    const bar = layer?.root.querySelector<HTMLElement>('.bar')
    layer?.root.querySelector('.menu')?.remove()
    if (bar && anchor) place(bar, anchor)
  }
  document.addEventListener('scroll', follow, { passive: true, capture: true })
  window.addEventListener('resize', follow, { passive: true })
  window.addEventListener('blur', () => layer && !document.hasFocus() && hide())
  chrome.runtime.onMessage.addListener((message) => {
    if (message === SETUP_CHANGED) void readSetup()
    else if (message === TOGGLE_ANSWER) scope.quickassistAnswer?.toggle()
    else if (message === STOP_ANSWER) scope.quickassistAnswer?.stop()
    else if ((message as FrameSelection).type === 'frame-selection') answerFrame(message as FrameSelection)
  })
  void readSetup().then(() => document.hasFocus() && update())
}

/** Most frames are advertisements that nobody uses, so nothing is asked before the mouse or the keyboard comes in. */
function startInFrame() {
  scope.quickassistRun = () => undefined
  let isRead = false
  const begin = () => {
    if (!isRead) void readSetup()
    isRead = true
  }
  followKeys(keysNow, onCommandInFrame)
  window.addEventListener('focus', begin)
  window.addEventListener('mouseover', begin, { passive: true, capture: true, once: true })
  chrome.runtime.onMessage.addListener((message) => {
    if (message === SETUP_CHANGED && isRead) void readSetup()
  })
  if (document.hasFocus()) begin()
}

// The background brings this script into a page more than once.
if (!scope.quickassistRun) (window === window.top ? start : startInFrame)()
