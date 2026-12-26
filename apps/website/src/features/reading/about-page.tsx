import type { ReactNode } from 'react'
import { To } from '@/components/links'
import { usePage } from '@/lib/use-page'
import { listOf } from '@quickassist/ui/lib/format'
import type { PublicSite } from '../site/api'
import { Owner } from './owner'
import { Case, ReadingPage, Text, type Reading } from './reading-page'

export function Component() {
  usePage('About', 'Who makes Party and runs it, what you can count on, and what is inside.')
  return <ReadingPage question="Who makes Party?" read={read} />
}

const read = (site: PublicSite): Reading => ({
  lead: site.business_name
    ? `Party is made and run by ${site.business_name}.`
    : 'Party is new. The name of who runs it has not been entered here yet.',
  rest: 'It answers the question in front of you: on a web page, on your screen or in a call. Nothing is sent before you press a key.',
  parts: [
    {
      id: 'what',
      title: 'What is it?',
      content: (
        <Text>
          <p>
            Two programs that answer questions where they come up. One is an extension for Chrome and Edge, the other an
            app for Windows. You select a text, take a picture of the screen or listen to a call, and the answer opens
            right there.
          </p>
          <p>
            The answers are written by AI models of other companies
            {site.ai_providers.length > 0 && `, at the moment ${listOf(site.ai_providers)}`}. Party asks them for you
            and shows what they write.
          </p>
        </Text>
      ),
    },
    {
      id: 'who',
      title: 'Who runs it?',
      content: (
        <Text>
          <Owner site={site} />
          <p>
            The page <To to="/contact">Contact</To> says how to reach us.
          </p>
        </Text>
      ),
    },
    {
      id: 'count-on',
      title: 'What can I count on?',
      content: (
        <div className="max-w-2xl space-y-7">
          <Case title="You start it">
            Party sends nothing before you press a key, press Send or start listening.{' '}
            <To to="/privacy#sent">See what is sent</To>
          </Case>
          <Case title="Others can see it">
            Party is an ordinary window. When you share or record your screen, it is in the picture.{' '}
            <To to="/help#calls">More about calls</To>
          </Case>
          <Case title="Calls are not kept">
            The sound of a call becomes text on our own server. Neither of the two is ever stored.{' '}
            <To to="/privacy#kept">See what is kept</To>
          </Case>
          <Case title="A plan ends by itself">
            You pay once for a number of days. Nothing renews, and no money is taken again.{' '}
            <To to="/pricing">See the prices</To>
          </Case>
          <Case title="You can leave">
            You delete your account yourself, with everything you wrote.{' '}
            <To to="/account/settings#leave">Open your settings</To>
          </Case>
        </div>
      ),
    },
    {
      id: 'inside',
      title: 'What is inside?',
      content: (
        <Text>
          <p>
            Calls are turned into text by NVIDIA Parakeet, an open speech model that is used here under the licence{' '}
            <Out to="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</Out>, in the smaller form that{' '}
            <Out to="https://github.com/k2-fsa/sherpa-onnx">sherpa-onnx</Out> has made of it.{' '}
            <Out to="https://github.com/snakers4/silero-vad">Silero VAD</Out> hears when somebody speaks.
          </p>
          <p>
            The letters are <Out to="https://github.com/EkType/Anek">Anek Latin</Out> and, in the examples,{' '}
            <Out to="https://github.com/googlefonts/literata">Literata</Out>. The icons are from{' '}
            <Out to="https://lucide.dev">Lucide</Out>. Thank you to everybody who made them.
          </p>
        </Text>
      ),
    },
  ],
})

const Out = ({ to, children }: { to: string; children: ReactNode }) => (
  <a href={to} rel="noreferrer" className="link">
    {children}
  </a>
)
