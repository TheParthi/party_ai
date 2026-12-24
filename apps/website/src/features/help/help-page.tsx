import type { ReactNode } from 'react'
import { Selected } from '@/components/selected'
import { usePage } from '@/lib/use-page'
import { useSite } from '../site/api'
import { topics } from './content'
import { KeyTables } from './key-table'

export function Component() {
  usePage('Help', 'Installing Party, its keys, limits and paying, what is sent and stored, and listening to calls.')
  const [start, ...rest] = topics(useSite().data?.support_email)
  const all = [start!, { id: 'keys', title: 'Keys', answers: [] }, ...rest]
  return (
    <div className="page pt-8 pb-28 md:pt-14">
      <h1 className="type-question">
        <Selected>What do you want to know?</Selected>
      </h1>
      <div className="mt-12 grid gap-x-16 gap-y-12 md:mt-20 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label="Topics" className="self-start lg:sticky lg:top-8">
          <ul className="flex flex-wrap gap-x-6 lg:flex-col">
            {all.map(({ id, title }) => (
              <li key={id}>
                <a href={`#${id}`} className="link inline-flex min-h-11 min-w-11 items-center">
                  {title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="space-y-20">
          {all.map(({ id, title, answers }) => (
            <Topic key={id} id={id} title={title}>
              {id === 'keys' ? (
                <KeyTables />
              ) : (
                <div className="space-y-9">
                  {answers.map(({ question, answer }) => (
                    <div key={question}>
                      <h3 className="text-xl font-semibold">{question}</h3>
                      <div className="mt-2 max-w-2xl space-y-3 text-lg text-selection-muted">{answer}</div>
                    </div>
                  ))}
                </div>
              )}
            </Topic>
          ))}
        </div>
      </div>
    </div>
  )
}

function Topic({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-label={title} className="scroll-mt-8 border-t pt-8">
      <h2 className="mb-8 type-figure">{title}</h2>
      {children}
    </section>
  )
}
