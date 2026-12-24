import { Link } from 'react-router'
import { useSite } from '@/features/site/api'
import { Brand } from './brand'

const LINKS = [
  { to: '/pricing', label: 'Prices' },
  { to: '/download', label: 'Download' },
  { to: '/help', label: 'Help' },
  { to: '/help#privacy', label: 'What is sent and stored' },
]

export function Footer() {
  const email = useSite().data?.support_email
  return (
    <footer className="bg-under">
      <div className="page flex flex-col gap-8 py-12 md:flex-row md:items-start md:justify-between">
        <div className="space-y-3">
          <Brand />
          <p className="max-w-sm text-sm text-muted">
            A browser extension for Chrome and Edge, and an app for Windows. Answers come from an AI model and can be
            wrong. Check what matters.
          </p>
        </div>
        <nav aria-label="Footer">
          <ul className="flex flex-wrap gap-x-7 gap-y-1">
            {LINKS.map(({ to, label }) => (
              <li key={to}>
                <Link to={to} className="link touch-link inline-block py-1">
                  {label}
                </Link>
              </li>
            ))}
            {email && (
              <li>
                <a href={`mailto:${email}`} className="link touch-link inline-block py-1">
                  {email}
                </a>
              </li>
            )}
          </ul>
        </nav>
      </div>
    </footer>
  )
}
