/** The first screen: the page asks what Party is, and Party answers it the way it answers everything. */
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { AnswerBox } from '@/components/answer-box'
import { Keys } from '@/components/keys'
import { useReducedMotion } from '@/lib/use-media'
import { StartButton } from './start-button'
import { PageStage } from './page/page-stage'

/** The order of the opening, and when each step starts. */
const STEPS = ['still', 'selected', 'pressed', 'open', 'ready'] as const
type Step = (typeof STEPS)[number]
const STARTS: Record<Step, number> = { still: 0, selected: 250, pressed: 1_050, open: 1_300, ready: 2_300 }

function useOpening() {
  const still = useReducedMotion()
  const [turn, setTurn] = useState(0)
  const [step, setStep] = useState<Step>('still')
  useEffect(() => {
    if (still) return
    const timers = STEPS.slice(turn === 0 ? 1 : 2).map((next) => {
      // Pressed again: the selection is there already, so it starts with the keys.
      return setTimeout(() => setStep(next), STARTS[next] - (turn === 0 ? 0 : STARTS.pressed))
    })
    return () => timers.forEach(clearTimeout)
  }, [still, turn])
  return {
    reached: (wanted: Step) => still || STEPS.indexOf(step) >= STEPS.indexOf(wanted),
    pressed: !still && step === 'pressed',
    again: () => {
      setStep('selected')
      setTurn((now) => now + 1)
    },
  }
}

export function Hero() {
  const { reached, pressed, again } = useOpening()
  return (
    <section className="page relative pt-6 pb-16 md:pt-10 lg:pb-24">
      <div className="flex flex-wrap items-center gap-x-[0.35em] gap-y-4 type-poster">
        <h1>
          <span className="band" data-swept={reached('selected')}>
            What is Party?
          </span>
        </h1>
        <button
          type="button"
          onClick={again}
          className="rounded-[0.12em]"
          aria-label="Alt and A: answer the headline again"
        >
          <Keys keys="Alt+A" down={pressed} className="text-[0.4em] tracking-[-0.01em] lg:text-[0.44em]" />
        </button>
      </div>
      <div className="mt-5 grid gap-x-12 gap-y-14 lg:mt-8 lg:grid-cols-[minmax(0,29rem)_minmax(0,1fr)] xl:gap-x-16">
        <div className="flex flex-col gap-12">
          <div className="min-h-[25rem] sm:min-h-[21rem]">
            {reached('open') && (
              <AnswerBox title="Answer">
                <div className="space-y-4 px-5 pt-4 pb-5 sm:px-6 sm:pt-5 sm:pb-6">
                  <p className="text-xl leading-snug font-medium">
                    Party is an AI assistant. Select a question on any page, press a key, and the answer opens below it.
                  </p>
                  <p className="text-muted">
                    One Party lives in Chrome and Edge. The other is an app for Windows: it sees your whole screen and
                    hears the other side of a call.
                  </p>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
                    <StartButton />
                    <Link to="/pricing" className="link touch-link">
                      See the prices
                    </Link>
                  </div>
                </div>
              </AnswerBox>
            )}
          </div>
          <YourTurn />
        </div>
        <PageStage ready={reached('ready')} />
      </div>
    </section>
  )
}

function YourTurn() {
  return (
    <div className="space-y-3 lg:px-6">
      <h2 className="type-figure">Your turn</h2>
      <p className="max-w-md text-lg">
        <span className="pointer-coarse:hidden">Select a text on the page and press its key.</span>
        <span className="hidden pointer-coarse:inline">Tap a text on the page, then the button below it.</span>{' '}
        Everything there works: the text, the question, the chart and the last line.
      </p>
      <p className="max-w-md text-lg text-muted">
        Alt and A are only where you start. In Party you choose your own keys.
      </p>
    </div>
  )
}
