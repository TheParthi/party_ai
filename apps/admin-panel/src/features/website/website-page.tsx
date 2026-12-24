import { ExternalLink } from 'lucide-react'
import { PageHeader, Section } from '@/components/ui/page'
import { LoadingNote, Skeleton } from '@/components/ui/skeleton'
import { ErrorState, Notice } from '@/components/ui/states'
import { useSettings } from '@/features/settings/api'
import { SettingsSections } from '@/features/system/settings-sections'
import { listOf } from '@/lib/format'
import { usePublicSite } from './api'
import { Emails } from './emails'
import { missingFrom, WEBSITE_SETTINGS } from './website-settings'

export function Component() {
  const settings = useSettings().data
  const missing = settings ? missingFrom(settings) : []
  return (
    <>
      <PageHeader
        title="Website"
        description="Who runs Party, what its pages say in your name, and who can come in. The website shows every change at once."
      />
      {missing.length > 0 && (
        <Notice tone="warning" className="max-w-3xl">
          <p className="font-medium">Your website still has to do without {listOf(missing)}.</p>
          <p>
            Its pages say so to every visitor. Whoever sells online in India has to show them, and Razorpay looks at
            these pages before you may take real money.
          </p>
        </Notice>
      )}
      <SettingsSections groups={WEBSITE_SETTINGS} saved="Saved. The website shows it now." />
      <Section
        split
        title="Emails"
        description="Party sends only one kind: the link to a new password, for somebody who has forgotten theirs."
      >
        <Emails />
      </Section>
      <Section
        split
        title="Pages in your name"
        description="Written for you, but not by a lawyer. Read them before you sell anything: what they promise, you promise."
      >
        <Pages />
      </Section>
    </>
  )
}

const PAGES = [
  {
    path: '/terms',
    title: 'Terms',
    text: 'Who may use Party, what nobody may do with it, and what you pay for when something goes wrong. People accept them when they make an account.',
  },
  {
    path: '/privacy',
    title: 'Your data',
    text: 'What is stored and how long, and who else receives it. It names the AI companies that you have turned on.',
  },
  {
    path: '/refunds',
    title: 'Money back',
    text: 'When people get their money back, when not, and how they ask for it.',
  },
  { path: '/contact', title: 'Contact', text: 'How people reach you, and who takes complaints.' },
  { path: '/about', title: 'About', text: 'What Party is, who runs it, and what people can count on.' },
]

function Pages() {
  const { data, error, refetch, isFetching } = usePublicSite()
  if (error && !data) {
    return (
      <ErrorState
        title="The address of the website could not be loaded"
        error={error}
        onRetry={() => void refetch()}
        retrying={isFetching}
        className="pt-0"
      />
    )
  }
  if (!data) {
    return (
      <div className="max-w-2xl space-y-5">
        <LoadingNote>Loading the address of the website</LoadingNote>
        {PAGES.map(({ path }) => (
          <Skeleton key={path} />
        ))}
      </div>
    )
  }
  return (
    <ul className="-mt-2.5 max-w-2xl text-sm">
      {PAGES.map(({ path, title, text }) => (
        <li key={path} className="grid gap-x-6 border-b py-2.5 last:border-0 sm:grid-cols-[8rem_minmax(0,1fr)]">
          <a
            href={`${data.website_url}${path}`}
            target="_blank"
            rel="noreferrer"
            className="touch-link inline-flex items-baseline gap-1 self-start justify-self-start font-medium underline underline-offset-2"
          >
            {title}
            <ExternalLink aria-hidden className="size-3.5 self-center" />
            <span className="sr-only">(new tab)</span>
          </a>
          <span className="text-muted">{text}</span>
        </li>
      ))}
    </ul>
  )
}
