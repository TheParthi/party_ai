/** Which part of the bar is open. It lives outside React so that a shortcut can change it. */
import { useSyncExternalStore } from 'react'

export type Card = 'menu' | 'answer' | 'listen'
export type Tab = 'home' | 'settings' | 'plans' | 'profile'
/** A page behind one of the tabs, with a way back. */
export type Page = 'shortcuts' | 'more' | null

export type Bar = {
  card: Card | null
  tab: Tab
  page: Page
  /** Hidden while it listens: only the sign that it listens stays. */
  tucked: boolean
  /** Of the card with the answer, in pixels. */
  width: number
  height: number
}

const KEY = 'qa-card'
export const SMALLEST = { width: 440, height: 380 }
const LARGEST = { width: 1000, height: 1000 }

/** A screen can be smaller than when the size was chosen. The pill needs its place above the card. */
export const inBounds = ({ width, height }: { width: number; height: number }) => {
  const room = { width: (window.screen.availWidth || 1280) - 32, height: (window.screen.availHeight || 800) - 88 }
  const clamp = (side: 'width' | 'height', value: number) => Math.round(Math.max(SMALLEST[side], Math.min(value, LARGEST[side], room[side])))
  return { width: clamp('width', width), height: clamp('height', height) }
}

function savedSize() {
  try {
    const { width, height } = JSON.parse(localStorage.getItem(KEY) ?? '') as Partial<Bar>
    if (Number.isFinite(width) && Number.isFinite(height)) return { width: width!, height: height! }
  } catch {
    // Never saved, or damaged.
  }
  return { width: 600, height: 620 }
}

const START: Bar = { card: null, tab: 'home', page: null, tucked: false, ...savedSize() }
let state = START
const listeners = new Set<() => void>()

export const getBar = () => state
export function setBar(change: Partial<Bar>) {
  state = { ...state, ...change }
  for (const listener of listeners) listener()
}
export const useBar = () =>
  useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }, getBar)

export const openCard = (card: Card | null) => setBar({ card, tucked: false })
export const openTab = (tab: Tab, page: Page = null) => setBar({ card: 'menu', tab, page, tucked: false })
export function resizeCard(size: { width: number; height: number }) {
  const next = inBounds(size)
  setBar(next)
  localStorage.setItem(KEY, JSON.stringify(next))
}
/** Tests, and the next person. */
export const resetBar = () => setBar({ ...START, width: state.width, height: state.height })
