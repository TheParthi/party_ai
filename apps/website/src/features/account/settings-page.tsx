import type { ReactNode } from 'react'
import { Selected } from '@/components/selected'
import { useCurrentUser } from '@/lib/session'
import { usePage } from '@/lib/use-page'
import { AccountBar } from './account-bar'
import { DeleteAccount } from './delete-account'
import { NameForm } from './name-form'
import { PasswordForm } from './password-form'

export function Component() {
  usePage('Settings', 'Your name, your password, and deleting your account.', { unlisted: true })
  const { full_name: name } = useCurrentUser()
  return (
    <div className="page pb-28">
      <AccountBar name={name} />
      <h1 className="pt-8 pb-14 type-statement md:pt-12 md:pb-20">
        <Selected>Settings</Selected>
      </h1>
      <Part title="Your name" text="It is shown to you here and in both programs.">
        <NameForm />
      </Part>
      <Part title="Password" text="Changing it signs you out everywhere else, also in the programs.">
        <PasswordForm />
      </Part>
      <Part id="leave" title="Delete your account" text="You do not have to ask anybody, and nothing renews.">
        <DeleteAccount />
      </Part>
    </div>
  )
}

type PartProps = { id?: string; title: string; text: string; children: ReactNode }

function Part({ id, title, text, children }: PartProps) {
  return (
    <section
      id={id}
      aria-label={title}
      className="grid gap-x-10 gap-y-7 border-t py-10 md:py-12 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]"
    >
      <div>
        <h2 className="type-figure">{title}</h2>
        <p className="mt-3 max-w-sm text-muted">{text}</p>
      </div>
      {children}
    </section>
  )
}
