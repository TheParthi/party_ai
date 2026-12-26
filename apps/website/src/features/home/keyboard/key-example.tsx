import { cn } from '@quickassist/ui/lib/utils'
import { AnswerBox } from '@/components/answer-box'
import { useWriting, Written, type Block } from '../writing'
import type { KeyInfo } from './content'
import { Sketch } from './sketch'

const NOTHING: Block[] = []

/** The selected text on paper, and below it what Party makes of it. `play` writes the answer; otherwise it is there. */
export function KeyExample({ letter, info, play }: { letter: string; info: KeyInfo; play: boolean }) {
  const { example, sketch, title } = info
  const { count, done } = useWriting(example?.to ?? NOTHING, letter, { wait: 250 })
  return (
    <div className="lg:min-h-[27rem]">
      <div aria-live="polite">
        <h3 className="type-figure">{info.name}</h3>
        <p className="mt-3 max-w-lg text-lg text-pretty text-ink">{info.does}</p>
      </div>
      <div className="mt-6 max-w-xl">
        {sketch && <Sketch kind={sketch} />}
        {example && (
          <>
            {/* A picture is of the whole page, so the whole page is marked. */}
            <div
              className={cn(
                'paper m-0 rounded-[10px] px-5 py-5 sm:px-6',
                example.picture && 'border-3 border-(--selection)',
              )}
            >
              {example.picture ? (
                <p className="mx-auto w-max px-8 py-4 text-2xl italic">{example.from}</p>
              ) : (
                <p className="text-lg leading-relaxed">
                  <span className="passage" aria-pressed="true">
                    {example.from}
                  </span>
                </p>
              )}
            </div>
            <AnswerBox title={title!} className="-mt-2 ml-4 sm:ml-10" busy={play && !done}>
              <div className="space-y-2.5 px-4 py-3.5 text-lg leading-snug">
                <Written blocks={example.to} count={play ? count : Infinity} waiting="Writing" />
              </div>
            </AnswerBox>
          </>
        )}
      </div>
    </div>
  )
}
