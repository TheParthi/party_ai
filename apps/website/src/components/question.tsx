import type { ReactNode } from 'react'
import { cn } from '@quickassist/ui/lib/utils'
import { Selected } from './selected'

type QuestionProps = {
  id?: string
  /** What a visitor asks at this point of the page. */
  title: string
  ground?: 'frame' | 'moss' | 'under'
  children: ReactNode
  className?: string
}

const GROUNDS = { frame: 'bg-frame', moss: 'bg-moss', under: 'bg-under' }

/** A part of the page: a selected question that lies across the seam, and its answer below. */
export function Question({ id, title, ground = 'frame', children, className }: QuestionProps) {
  return (
    <section id={id} aria-label={title} className={GROUNDS[ground]}>
      <div className="page pb-24 md:pb-36">
        <h2 className="question-seam type-question">
          <Selected>{title}</Selected>
        </h2>
        <div className={cn('mt-8 md:mt-10', className)}>{children}</div>
      </div>
    </section>
  )
}

/** The first sentences of an answer, on the second edge. */
export function Lead({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('max-w-2xl text-lg md:ml-[8%] md:text-xl md:leading-normal', className)}>{children}</p>
}
