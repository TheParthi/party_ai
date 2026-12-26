/** Signing in and signing up with Google. The server leads there and back, so this is a link and no request. */
import { useSearchParams } from 'react-router'
import { GoogleButton, GoogleLabel } from '@quickassist/ui/google-button'
import { FormError } from '@quickassist/ui/field'
import { ToNewTab } from '@/components/links'
import { useSite } from '../site/api'

export const googleAddress = (next: string) => `/api/v1/auth/google?next=${encodeURIComponent(next)}`

export const GoogleLink = ({ next }: { next: string }) => (
  <GoogleButton asChild className="h-13">
    <a href={googleAddress(next)}>
      <GoogleLabel />
    </a>
  </GoogleButton>
)

/** Google can make an account without the form that says this. */
export const Agreement = () => (
  <p className="text-muted">
    With an account you agree to the <ToNewTab to="/terms">terms</ToNewTab> and say that you are 18 or older. See{' '}
    <ToNewTab to="/privacy">what happens to your data</ToNewTab>.
  </p>
)

/** Above the fields. Nothing while the server has no keys for Google. */
export function WithGoogle({ next }: { next: string }) {
  const problem = PROBLEMS[useSearchParams()[0].get('problem') ?? '']
  const offered = useSite().data?.google_sign_in
  return (
    <>
      {problem && <FormError message={problem} />}
      {offered && (
        <>
          <GoogleLink next={next} />
          <p className="flex items-center gap-4 text-muted before:flex-1 before:border-t after:flex-1 after:border-t">
            or with your email address
          </p>
        </>
      )}
    </>
  )
}

/** What the server says when somebody comes back from Google without a sign-in. */
const PROBLEMS: Record<string, string | undefined> = {
  google_failed: 'Signing in with Google did not work. Try again.',
  google_cancelled: 'You did not finish signing in with Google. Nothing has changed.',
  google_unverified: 'Google has not checked your email address yet. Confirm it at Google first, then try again.',
  google_off: 'Signing in with Google is not possible at the moment. Use your email address.',
  use_password: 'There is already an account with this email address. Sign in with its password.',
  signup_closed: 'You have no account yet, and new ones cannot be made at the moment.',
  account_disabled: 'This account is switched off. Write to us if you do not know why.',
  too_many_requests: 'There were too many attempts from your network. Wait a few minutes and try again.',
}
