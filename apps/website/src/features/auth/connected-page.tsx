/** After somebody has agreed, or said no. */
import { useLocation } from 'react-router'
import type { Schema } from '@quickassist/shared-types'
import { To } from '@/components/links'
import { usePage } from '@/lib/use-page'
import { programOf } from './connect-page'
import { Columns } from './entrance'

type Client = Schema<'BrowserSignInAsked'>['client']

export function Component() {
  usePage('Signed in', 'Go back to the program.', { unlisted: true })
  const client = (useLocation().state as { client?: Client | null } | null)?.client
  if (client === null) {
    return (
      <Columns title="Nobody was signed in" aside={null}>
        <p className="text-lg">
          You can close this page. If you did not open it yourself, there is nothing else to do.
        </p>
      </Columns>
    )
  }
  return (
    <Columns title="Done" aside={null}>
      <p className="text-lg">
        Go back to the {client ? programOf(client) : 'program'}. It signs in by itself, and you can close this page.
      </p>
      <p>
        What you have used and your plans are also in <To to="/account">your account</To>.
      </p>
    </Columns>
  )
}
