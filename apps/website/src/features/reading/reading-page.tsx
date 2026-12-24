/** A page to read: a question, its short answer in the box of the product, and below it the whole text. */
import { useEffect, useRef, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { LoadingNote, Skeleton } from '@quickassist/ui/skeleton'
import { AnswerBox } from '@/components/answer-box'
import { Problem } from '@/components/problem'
import { Sections, type Part } from '@/components/sections'
import { Selected } from '@/components/selected'
import { useSite, type PublicSite } from '../site/api'

export type Reading = {
  /** The answer in one sentence. The text below never takes it back. */
  lead: ReactNode
  /** What else matters to most people. */
  rest: ReactNode
  parts: Part[]
}

type ReadingPageProps = {
  question: string
  /** What the text says, with what the owner has entered. */
  read: (site: PublicSite) => Reading
  numbered?: boolean
  /** The day of the last change, for texts that people agree to. */
  changed?: string
}

export function ReadingPage({ question, read, numbered, changed }: ReadingPageProps) {
  const { data, error, refetch, isFetching } = useSite()
  const reading = data && read(data)
  useScrollToPart(Boolean(reading))
  return (
    <div className="page pt-8 pb-28 md:pt-14 print:py-0">
      <h1 className="type-question">
        <Selected>{question}</Selected>
      </h1>
      <div className="mt-6 md:mt-8">
        {error && !reading ? (
          <Problem
            title="This page could not be loaded"
            error={error}
            onRetry={() => void refetch()}
            retrying={isFetching}
          />
        ) : (
          <Sections name="Questions" kind="questions" numbered={numbered} parts={reading?.parts ?? []}>
            <AnswerBox
              title="Answer"
              busy={!reading}
              foot={changed && `Last changed on ${changed}. The whole text is below.`}
              className="max-w-2xl"
            >
              <div className="space-y-3 px-5 pt-4 pb-5 sm:px-6 sm:pt-5 sm:pb-6">
                {reading ? (
                  <>
                    <p className="text-xl leading-snug font-medium">{reading.lead}</p>
                    <p className="md:text-lg">{reading.rest}</p>
                  </>
                ) : (
                  <>
                    <LoadingNote>Loading the text</LoadingNote>
                    <Skeleton className="h-7 max-w-lg" />
                    <Skeleton className="h-5" />
                  </>
                )}
              </div>
            </AnswerBox>
          </Sections>
        )}
      </div>
    </div>
  )
}

/** The part that the address names was not there yet when the browser looked for it. */
function useScrollToPart(isThere: boolean) {
  const { hash } = useLocation()
  const waited = useRef(!isThere)
  useEffect(() => {
    if (!isThere || !waited.current) return
    waited.current = false
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [isThere, hash])
}

/** The text of a part. */
export const Text = ({ children }: { children: ReactNode }) => (
  <div className="max-w-2xl space-y-3 text-lg">{children}</div>
)

/** Several cases, of which one or more are the reader's. */
export const Cases = ({ children }: { children: ReactNode }) => (
  <ul className="list-disc space-y-2 pl-5 marker:text-control">{children}</ul>
)

/** A question within a part, and its answer. */
export const Case = ({ title, children }: { title: string; children: ReactNode }) => (
  <div>
    <h3 className="text-xl font-semibold">{title}</h3>
    <div className="mt-1.5 max-w-2xl space-y-3 text-lg">{children}</div>
  </div>
)
