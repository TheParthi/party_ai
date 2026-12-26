/** A web page on which the visitor can use the extension: select, press a key or a button, read the answer below. */
import { useEffect, useRef, useState } from 'react'
import { Keys } from '@/components/keys'
import { useStageKeys } from '../stage-keys'
import { Capture } from './capture'
import { Chart } from './chart'
import { ACTIONS, ANSWERS, OFFERED, passageFor, PASSAGES, type ActionId, type PassageId } from './content'
import { PageAnswer, type Place } from './page-answer'

const PLACE_OF: Partial<Record<PassageId, Place>> = { problem: 'above', chart: 'between' }

type Open = { passage: PassageId; action: ActionId; run: number }

export function PageStage({ ready = true }: { ready?: boolean }) {
  const stage = useRef<HTMLElement>(null)
  const chart = useRef<HTMLDivElement>(null)
  const runs = useRef(0)
  const [selected, setSelected] = useState<PassageId | null>(null)
  const [open, setOpen] = useState<Open | null>(null)
  const [hidden, setHidden] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [greeted, setGreeted] = useState(false)

  // Once, when the headline has finished: the first question is selected, and the visitor goes on from there.
  if (ready && !greeted) {
    setGreeted(true)
    setSelected('question')
  }

  function select(passage: PassageId) {
    setSelected(passage)
    setOpen(null)
    setChoosing(false)
  }

  function run(action: ActionId) {
    // A key that has nothing to say about this text takes the text it is made for.
    const passage = selected && ANSWERS[selected][action] ? selected : passageFor(action)
    show(passage, action)
  }

  /** Only a part of the page: the visitor drags over it. */
  function draw() {
    setOpen(null)
    setChoosing(true)
  }

  function show(passage: PassageId, action: ActionId) {
    runs.current += 1
    setSelected(passage)
    setChoosing(false)
    setHidden(false)
    setOpen({ passage, action, run: runs.current })
  }

  useStageKeys(stage, (key) => {
    if (key === 'Escape') {
      if (!open && !choosing) return false
      setOpen(null)
      setChoosing(false)
      return true
    }
    if (key === 'H') {
      if (open) setHidden(!hidden)
      return open !== null
    }
    if (key === 'Shift+X') {
      draw()
      return true
    }
    const action = (Object.keys(ACTIONS) as ActionId[]).find((id) => ACTIONS[id].key === key)
    if (action) run(action)
    return action !== undefined
  })

  /** Text that was selected with the mouse: the whole passage it lies in counts. */
  useEffect(() => {
    const paper = stage.current!
    const onPointerUp = () => {
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed) return
      const range = selection.getRangeAt(0)
      const touched = [...paper.querySelectorAll<HTMLElement>('[data-passage]')].find((one) =>
        range.intersectsNode(one),
      )
      if (!touched) return
      selection.removeAllRanges()
      select(touched.dataset.passage as PassageId)
    }
    document.addEventListener('pointerup', onPointerUp)
    return () => document.removeEventListener('pointerup', onPointerUp)
  }, [])

  const below = (passage: PassageId) => {
    const place = PLACE_OF[passage] ?? 'below'
    if (open?.passage === passage) {
      return (
        <PageAnswer
          key={open.run}
          action={open.action}
          passage={passage}
          hidden={hidden}
          place={place}
          onClose={() => setOpen(null)}
        />
      )
    }
    if (selected !== passage || choosing || open) return null
    return <Offer passage={passage} above={place === 'above'} onRun={run} />
  }
  const text = (passage: Exclude<PassageId, 'chart'>) => (
    <Passage id={passage} selected={selected === passage} onSelect={select} />
  )

  return (
    <article ref={stage} aria-label="Demo: a page to try Party on" className="window">
      <header className="window-bar">
        <p>
          Demo page<span className="pointer-coarse:hidden">. Select a text, then press its key.</span>
        </p>
        <span aria-hidden className="window-buttons">
          <i />
          <i />
          <i />
        </span>
      </header>
      <div className="paper relative px-5 pt-7 pb-8 sm:px-9 sm:pt-9 sm:pb-10">
        <h2 className="mb-4 text-[1.75rem] leading-tight font-semibold tracking-[-0.015em] sm:text-[2.125rem]">
          How the monsoon works
        </h2>
        <div className="relative">
          <p className="leading-[1.7]">{text('paragraph')}</p>
          {below('paragraph')}
        </div>
        <div className="relative mt-5">
          <p className="text-lg leading-snug font-semibold sm:text-xl">{text('question')}</p>
          {below('question')}
        </div>
        <div className="relative mt-7">
          <div ref={chart}>
            <Chart chosen={selected === 'chart'} onTake={() => run('picture')} onDraw={draw} />
          </div>
          {open?.passage === 'chart' && below('chart')}
        </div>
        <div className="relative mt-6">
          <p className="leading-[1.7]">{text('problem')}</p>
          {below('problem')}
        </div>
        {choosing && (
          <Capture target={chart} onCancel={() => setChoosing(false)} onTake={() => show('chart', 'picture')} />
        )}
      </div>
    </article>
  )
}

type PassageProps = { id: Exclude<PassageId, 'chart'>; selected: boolean; onSelect: (id: PassageId) => void }

/** Not a <button>: its text could not be selected with the mouse. */
function Passage({ id, selected, onSelect }: PassageProps) {
  return (
    <span
      role="button"
      tabIndex={0}
      data-passage={id}
      aria-pressed={selected}
      className="passage"
      onClick={() => onSelect(id)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        onSelect(id)
      }}
    >
      {PASSAGES[id]}
    </span>
  )
}

type OfferProps = { passage: PassageId; above: boolean; onRun: (action: ActionId) => void }

/** The bar the extension can show under a selection. */
function Offer({ passage, above, onRun }: OfferProps) {
  return (
    <div
      role="group"
      aria-label="What Party can do with it"
      className={`offer absolute left-0 z-10 ${above ? 'bottom-full mb-2.5' : 'top-full mt-2.5'}`}
    >
      {OFFERED[passage].map((id) => (
        <button key={id} type="button" onClick={() => onRun(id)}>
          <Keys keys={`Alt+${ACTIONS[id].key}`} className="text-sm pointer-coarse:hidden" />
          {ACTIONS[id].verb}
        </button>
      ))}
    </div>
  )
}
