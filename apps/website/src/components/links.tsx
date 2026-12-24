/** Links in running text. */
import type { ReactNode } from 'react'
import { Link } from 'react-router'

type ToProps = { to: string; children: ReactNode }

export const To = ({ to, children }: ToProps) => (
  <Link to={to} className="link">
    {children}
  </Link>
)

/** Beside something that is being filled in: what was typed stays. */
export const ToNewTab = ({ to, children }: ToProps) => (
  <Link to={to} target="_blank" rel="noopener" className="link">
    {children}
    <span className="sr-only"> (opens in a new tab)</span>
  </Link>
)

export const MailTo = ({ email }: { email: string }) => (
  <a href={`mailto:${email}`} className="link wrap-anywhere">
    {email}
  </a>
)
