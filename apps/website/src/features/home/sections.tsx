/** Everything below the first screen: the next questions of a visitor, in the order they come up. */
import { Link } from 'react-router'
import { Keys } from '@/components/keys'
import { Lead, Question } from '@/components/question'
import { limitsInWords, periodOf } from '@quickassist/ui/lib/plans'
import { PriceList } from '@/features/plans/price-list'
import { useSite } from '@/features/site/api'
import { Compare } from './compare'
import { DesktopStage } from './desktop/desktop-stage'
import { Keyboard } from './keyboard/keyboard'
import { StartButton } from './start-button'

export function OnAPage() {
  return (
    <Question title="What can it do on a page?" ground="moss">
      <Lead>
        Ten keys, close together. Most of them work on the text you selected, and the answer opens right there. Press
        one.
      </Lead>
      <Keyboard />
    </Question>
  )
}

const APP_KEYS = [
  ['Ctrl+2', 'Take the whole screen and answer the question on it'],
  ['Ctrl+Shift+2', 'Take only a part of the screen'],
  ['Ctrl+3', 'Listen to a call, or stop'],
  ['Ctrl+Shift+A', 'Answer the selected question, in any program'],
  ['Ctrl+1', 'Hide or show the bar'],
  ['Ctrl+4', 'Hide or show the answer'],
]

export function OutsideTheBrowser() {
  return (
    <Question title="And outside the browser?">
      <Lead>
        The Windows app is a small bar at the top of the screen, in front of every program. Capture answers the question
        on your screen. Listen writes down what the others in a call say, and answers their questions while they talk.
      </Lead>
      <div className="mt-10 md:mt-14">
        <DesktopStage />
      </div>
      <div className="mt-10 grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <dl className="grid gap-x-12 sm:grid-cols-2">
          {APP_KEYS.map(([keys, does]) => (
            <div key={keys} className="flex flex-col gap-2 border-t py-4">
              <dt>
                <Keys keys={keys!} />
              </dt>
              <dd>{does}</dd>
            </div>
          ))}
        </dl>
        <div className="space-y-4 text-lg lg:border-t lg:pt-4">
          <p>Your own microphone is off. It is only used when you turn it on.</p>
          <p>Upload your resume once, and answers fit your field and your experience.</p>
          <p>Choose any keys you like. While Party has a key, no other program reacts to it.</p>
        </div>
      </div>
    </Question>
  )
}

export function WhichOne() {
  return (
    <Question title="Which one do I need?" ground="moss">
      <Lead>
        Take the extension if you mostly read in Chrome or Edge. Take the Windows app if you also work in other programs
        or sit in calls. You can use both with one account.
      </Lead>
      <Compare />
    </Question>
  )
}

export function Prices() {
  return (
    <Question title="What does it cost?">
      <Lead className="mb-14">
        Each product has its own plans, and each starts free. If you use both, you choose a plan for each.
      </Lead>
      <PriceList />
    </Question>
  )
}

const FACTS = [
  {
    title: 'What leaves my computer?',
    text: 'Nothing, until you press a key. Then the text you selected, or a picture of the page or the screen, goes through the Party server to an AI company, which writes the answer.',
  },
  {
    title: 'What is kept?',
    text: 'Your conversations, so that you can open them again. You can delete them. A picture is gone after the answer, unless you choose to keep pictures. The sound and the text of a call are never stored.',
  },
  {
    title: 'Is it always right?',
    text: 'No. An AI model can be wrong and sound sure of itself. Check names, numbers and everything that matters.',
  },
  {
    title: 'May I use it anywhere?',
    text: 'Not in an exam or a test that forbids help. And before you listen to a call, tell the others.',
  },
]

export function Honest() {
  return (
    <Question title="What should I know first?" ground="moss">
      <div className="grid gap-x-16 gap-y-10 md:ml-[8%] md:grid-cols-2">
        {FACTS.map(({ title, text }) => (
          <div key={title}>
            <h3 className="text-xl font-semibold">{title}</h3>
            <p className="mt-2 max-w-md text-lg text-muted">{text}</p>
          </div>
        ))}
      </div>
      <p className="mt-10 text-lg md:ml-[8%]">
        <Link to="/help" className="link touch-link">
          More answers are on the help page
        </Link>
      </p>
    </Question>
  )
}

export function TryIt() {
  const site = useSite().data
  const open = site?.products.some((product) => product.free_for_all)
  const free = site?.products.flatMap((product) => product.plans).filter((plan) => plan.is_free) ?? []
  const same = free.length === 2 && limitsInWords(free[0]!) === limitsInWords(free[1]!)
  return (
    <section aria-label="Can I try it free?">
      <div className="page grid items-center gap-x-16 gap-y-10 pb-24 md:grid-cols-[minmax(0,1fr)_auto] md:pb-32">
        <div>
          <h2 className="question-seam type-question">
            <span className="band">Can I try it free?</span>
          </h2>
          <div className="mt-8 max-w-2xl space-y-7 md:mt-10 md:ml-[8%]">
            <p className="min-h-[5rem] text-lg md:text-xl md:leading-normal">
              Yes.{' '}
              {!open && same
                ? `You get ${limitsInWords(free[0]!)} ${periodOf(free[0]!)}, in each product.`
                : 'Make an account and use both products.'}{' '}
              You do not enter a card.
            </p>
            <StartButton />
          </div>
        </div>
        <img src="/favicon.svg" alt="" width={300} height={300} loading="lazy" className="w-44 md:w-64 lg:w-80" />
      </div>
    </section>
  )
}
