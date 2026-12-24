import { Link } from 'react-router'
import { useSite } from '@/features/site/api'
import { Brand } from './brand'

/** What Party is, who is behind it, and what you agree to. */
const LINKS = [
  [
    { to: '/pricing', label: 'Prices' },
    { to: '/download', label: 'Download' },
    { to: '/help', label: 'Help' },
  ],
  [
    { to: '/about', label: 'About' },
    { to: '/contact', label: 'Contact' },
  ],
  [
    { to: '/terms', label: 'Terms' },
    { to: '/privacy', label: 'Privacy' },
    { to: '/refunds', label: 'Refunds' },
  ],
]

export function Footer() {
  const owner = useSite().data?.business_name
  return (
    <footer className="border-t print:hidden">
      <div className="page flex flex-col gap-10 py-12 md:flex-row md:justify-between">
        <div className="space-y-3">
          <Brand />
          <p className="max-w-sm text-sm text-muted">
            A browser extension for Chrome and Edge, and an app for Windows. Answers come from an AI model and can be
            wrong. Check what matters.
          </p>
          {owner && <p className="text-sm text-muted">Party is run by {owner}.</p>}
        </div>
        <nav aria-label="Footer" className="flex flex-wrap justify-between gap-6 sm:justify-start sm:gap-x-16 md:-mt-2">
          {LINKS.map((group) => (
            <ul key={group[0]!.to}>
              {group.map(({ to, label }) => (
                <li key={to}>
                  <Link to={to} className="link inline-flex min-h-11 min-w-11 items-center">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          ))}
        </nav>
      </div>
    </footer>
  )
}
