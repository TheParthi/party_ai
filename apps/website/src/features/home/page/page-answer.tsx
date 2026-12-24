import { cn } from '@quickassist/ui/lib/utils'
import { AnswerBox } from '@/components/answer-box'
import { plainText, useWriting, Written } from '../writing'
import { ACTIONS, ANSWERS, type ActionId, type PassageId } from './content'

/** An answer lies over what follows. Under the chart it makes room instead, or it would cover the last line. */
export type Place = 'below' | 'above' | 'between'
const PLACES: Record<Place, string> = {
  below: 'absolute top-full mt-2.5',
  above: 'absolute bottom-full mb-2.5',
  between: 'mt-3',
}

type PageAnswerProps = {
  passage: PassageId
  action: ActionId
  hidden: boolean
  place: Place
  onClose: () => void
}

export function PageAnswer({ passage, action, hidden, place, onClose }: PageAnswerProps) {
  const blocks = ANSWERS[passage][action]!
  const { count, done } = useWriting(blocks, action)
  const { title } = ACTIONS[action]
  return (
    <>
      <div hidden={hidden} className={cn('left-0 z-10 w-full max-w-[30rem]', PLACES[place])}>
        <AnswerBox title={title} busy={!done} onClose={onClose} foot="Written in advance for this demo.">
          <div className="space-y-2.5 px-3.5 py-3 leading-relaxed">
            <Written blocks={blocks} count={count} waiting={action === 'picture' ? 'Reading the picture' : 'Writing'} />
          </div>
        </AnswerBox>
      </div>
      {/* Read out once and whole, not word by word. */}
      <p role="status" className="sr-only">
        {done && !hidden && `${title}: ${plainText(blocks)}`}
      </p>
    </>
  )
}
