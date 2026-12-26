/** What is left of the plan, in the pill, where it is in sight without opening anything. The whole of it is under Plans. */
import { Fragment, useEffect, useRef } from 'react'
import { allowanceTone, describeTracker, type Allowance } from '@ui/lib/allowance'
import { formatNumber } from '@ui/lib/format'
import { useAllowance } from '@/panel/allowance'
import { useChat } from '@/panel/chat'
import { useMeeting } from '@/panel/meeting/store'
import { ALLOWANCE, queryClient } from '@/panel/query'

const readAgain = () => void queryClient.invalidateQueries({ queryKey: ALLOWANCE })

/** The server writes down the minutes of listening about this often. */
const MINUTE = 60_000

function useReadingAfter(goesOn: boolean) {
  const before = useRef(goesOn)
  useEffect(() => {
    if (before.current && !goesOn) readAgain()
    before.current = goesOn
  }, [goesOn])
}

/** Read again after every answer, every minute while it listens, and when somebody comes back, perhaps from paying. */
function useFreshAllowance() {
  const { activity } = useChat()
  const { status, questions } = useMeeting()
  const isHearing = status !== 'off'
  useReadingAfter(activity !== 'idle' || questions.some(({ suggestion }) => suggestion?.status === 'waiting' || suggestion?.status === 'writing'))
  useReadingAfter(isHearing)
  useEffect(() => {
    if (!isHearing) return
    const timer = setInterval(readAgain, MINUTE)
    return () => clearInterval(timer)
  }, [isHearing])
  useEffect(() => {
    window.addEventListener('focus', readAgain)
    return () => window.removeEventListener('focus', readAgain)
  }, [])
  return useAllowance().data
}

const WORDS: Record<Allowance['kind'], [one: string, many: string]> = { TEXT: ['text', 'text'], IMAGE: ['picture', 'pictures'], AUDIO: ['min', 'min'] }
const TONES = { normal: undefined, warning: 'font-semibold text-warning', danger: 'font-semibold text-danger' }

function shortly({ kind, used, limit }: Allowance) {
  const left = Math.max(limit! - used, 0)
  const amount = kind === 'AUDIO' ? Math.floor(left / 60) : left
  return `${formatNumber(amount)} ${WORDS[kind][amount === 1 ? 0 : 1]}`
}

/** "17 text, 1 picture, 12 min left". Nothing while it is not known, so that no number is a guess. */
export function Left() {
  const plan = useFreshAllowance()
  if (!plan) return null
  const limited = plan.allowances.filter(({ limit }) => limit !== null)
  if (plan.source === 'NONE' || !limited.length) return <span className="left">{plan.source === 'NONE' ? 'No plan yet' : 'No limits'}</span>
  return (
    <span className="left" title={`Left: ${describeTracker(limited)}`}>
      {limited.map((one, index) => (
        <Fragment key={one.kind}>
          {index > 0 && ', '}
          <span className={TONES[allowanceTone(one)]}>{shortly(one)}</span>
        </Fragment>
      ))}{' '}
      left
    </span>
  )
}
