/**
 * The shortcuts on the page, and the bar under selected text. Both work only on sites the user has allowed. The bar is
 * off until the user turns it on, appears only for text that is worth asking about, and sends nothing by itself.
 */
import type { SelectionAction } from '@/shared/intents'
import { button, CLOSE_ICON, createLayer, icon, MARK_ICON } from '@/shared/layer'
import { readPress } from '@/shared/press'
import { ON_SELECTION, type Command } from '~/shared/commands'
import { SETUP_CHANGED, TOGGLE_ANSWER, type ContentMessage, type PageSetup } from '~/shared/messages'
import { selectionInPage } from '~/shared/page'
import { anchorOf, place, type Anchor } from './anchor'
import type { showAnswer } from './answer'

const MIN_CHARS = 3
const MAX_CHARS = 50_000

type Scope = { quickassistRun?: (action: SelectionAction, fallback?: string) => void; quickassistAnswer?: typeof showAnswer }
const scope = globalThis as Scope

let layer: ReturnType<typeof createLayer> | null = null
let anchor: Anchor | null = null
let setup: PageSetup = { ok: true, on: false, bar: false, keys: {} }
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
  if (!scope.quickassistAnswer) await tell({ type: 'load-answer' })
  scope.quickassistAnswer?.(action, selection, at)
}

const ICONS = {
  answer: icon('<path d="M20 6 9 17l-5-5"/>'),
  explain: icon('<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.800 1-2.300A7 7 0 0 0 12 2z"/>'),
  summarize: icon('<path d="M4 6h16M4 12h10M4 18h13"/>'),
  code: icon('<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>'),
  more: icon('<circle cx="12" cy="5" r=".6"/><circle cx="12" cy="12" r=".6"/><circle cx="12" cy="19" r=".6"/>'),
}
const CSS = `
  .bar { position: fixed; border-radius: 20px; animation: in .12s ease-out; }
  .bar button { border-radius: 16px; }
  .line { width: 1px; height: 20px; margin: 0 2px; background: light-dark(#dcdcda, #4a4a4a); }
  .menu { position: fixed; display: grid; padding: 4px; border-radius: 12px; background: light-dark(#fff, #212121); color: light-dark(#1c1c1b, #f0f0f0);
    border: 1px solid light-dark(#dcdcda, #4a4a4a); box-shadow: 0 10px 28px -8px rgb(0 0 0 / .35); }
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
  bar.setAttribute('aria-label', 'QuickAssist')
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
  document.documentElement.append(layer.host)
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
    entry('Translate', 'TRANSLATE'),
    entry('Rewrite', 'REWRITE'),
    entry('Find the problem in this code', 'DEBUG'),
    button(`${CLOSE_ICON}Hide until this page is reloaded`, {
      onClick: () => {
        dismissed = true
        hide()
      },
    }),
  )
  layer.root.append(menu)
  const box = more.getBoundingClientRect()
  place(menu, () => box)
}

function update() {
  if (dismissed || !setup.on || !setup.bar || !isAlive()) return hide()
  const selection = meaningfulSelection()
  const isAnswered = scope.quickassistAnswer?.isOpen() && String(selection) === answering
  if (selection && !isAnswered) show(selection)
  else hide()
}

const isOurs = (event: Event) => layer !== null && event.composedPath().includes(layer.host)

function onKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape') hide()
  if (!event.isTrusted || event.repeat || !setup.on || !isAlive() || !(event.ctrlKey || event.altKey || /^F\d+$/.test(event.key))) return
  const { keys, isComplete } = readPress(event)
  const found = isComplete && (Object.keys(setup.keys) as Command[]).find((command) => setup.keys[command] === keys)
  if (!found) return
  event.preventDefault()
  event.stopImmediatePropagation()
  const action = ON_SELECTION[found]
  if (action) return void run(action)
  if (found === 'toggle-answer') return scope.quickassistAnswer?.toggle()
  if (found === 'stop-answer') scope.quickassistAnswer?.stop()
  void tell({ type: 'command', command: found })
}

async function readSetup() {
  const reply = (await tell({ type: 'page-setup' })) as PageSetup | undefined
  if (reply?.ok) setup = reply
  if (!setup.on || !setup.bar) hide()
}

function start() {
  scope.quickassistRun = (action, fallback) => void run(action, fallback)
  // The selection is final when the button or key is released; before that nothing is drawn or measured.
  document.addEventListener('mouseup', (event) => !isOurs(event) && setTimeout(update), { passive: true })
  document.addEventListener('keyup', (event) => (event.shiftKey || event.key === 'Shift') && !event.altKey && !event.ctrlKey && update(), { passive: true })
  document.addEventListener('mousedown', (event) => !isOurs(event) && hide(), { passive: true, capture: true })
  window.addEventListener('keydown', onKeyDown, { capture: true })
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
    if (message === TOGGLE_ANSWER) scope.quickassistAnswer?.toggle()
  })
  void readSetup().then(() => document.hasFocus() && update())
}

// The background brings this script into a page more than once.
if (!scope.quickassistRun) start()
