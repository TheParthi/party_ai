import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Link, useLocation } from 'react-router'
import { z } from 'zod'
import { Button } from '@quickassist/ui/button'
import { Field, FormError } from '@quickassist/ui/field'
import { Input } from '@quickassist/ui/input'
import { LoadingNote, Skeleton } from '@quickassist/ui/skeleton'
import { AnswerBox } from '@/components/answer-box'
import { FocusHere } from '@/components/focus-here'
import { MailTo } from '@/components/links'
import { Problem } from '@/components/problem'
import { api, ApiError } from '@/lib/api'
import { showProblems } from '@/lib/forms'
import { useSession } from '@/lib/session'
import { usePage } from '@/lib/use-page'
import { useSite } from '../site/api'
import { Columns } from './entrance'
import { Beside } from './reminder'
import { emailSchema } from './schemas'

const schema = z.object({ email: emailSchema })

export function Component() {
  usePage('Forgotten password', 'Get a link by email and choose a new password for your Party account.')
  const { data: site, error, refetch, isFetching } = useSite()
  const isSignedIn = useSession().status === 'signed-in'
  return (
    <Columns title="Forgotten your password?" aside={site?.password_links && <WhatHappens />}>
      {site ? (
        site.password_links ? (
          <AskForLink />
        ) : (
          <AskUs email={site.support_email} />
        )
      ) : error ? (
        <Problem
          title="This page could not be loaded"
          error={error}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : (
        <>
          <LoadingNote>Loading</LoadingNote>
          <Skeleton className="h-6" />
          <Skeleton className="h-12" />
          <Skeleton className="h-13" />
        </>
      )}
      {!isSignedIn && (
        <p>
          You remember it?{' '}
          <Link to="/signin" className="link touch-link">
            Sign in
          </Link>
        </p>
      )}
    </Columns>
  )
}

function AskForLink() {
  const session = useSession()
  const { state } = useLocation()
  const client = useQueryClient()
  // What was typed on the page for signing in is not typed again.
  const known = session.status === 'signed-in' ? session.user.email : (state as { email?: string } | null)?.email
  const [sentTo, setSentTo] = useState<string>()
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { email: known ?? '' } })
  const { errors, isSubmitting } = form.formState

  const submit = form.handleSubmit(async (values) => {
    try {
      await api.post<void>('/auth/forgot-password', values)
      setSentTo(values.email)
    } catch (error) {
      showProblems(form, error)
      // The server cannot send emails any more: the page then says whom to write to.
      if (error instanceof ApiError && error.code === 'no_mail') void client.invalidateQueries({ queryKey: ['site'] })
    }
  })

  if (sentTo) {
    return (
      <FocusHere>
        <AnswerBox title="Check your email">
          <div className="space-y-3 px-5 pt-4 pb-5">
            <p className="text-lg font-medium">
              If there is an account for <span className="wrap-anywhere">{sentTo}</span>, a link is on its way there.
            </p>
            <p className="text-muted">
              Nothing after a few minutes? Look in your spam folder, and check the address above.
            </p>
            <Button className="h-11" onClick={() => setSentTo(undefined)}>
              Send it again or change the address
            </Button>
          </div>
        </AnswerBox>
      </FocusHere>
    )
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <p className="text-lg">We send a link to the email address of your account. With it you choose a new password.</p>
      <Field label="Email" error={errors.email?.message}>
        {(control) => (
          <Input {...control} {...form.register('email')} type="email" autoComplete="username" className="h-12" />
        )}
      </Field>
      <FormError message={errors.root?.message} />
      <Button type="submit" variant="primary" pending={isSubmitting} className="h-13 w-full text-base">
        Send the link
      </Button>
    </form>
  )
}

/** A person does it as long as the server sends no emails. */
const AskUs = ({ email }: { email: string }) => (
  <div className="space-y-3 text-lg">
    {email ? (
      <>
        <p>
          Write to <MailTo email={email} /> from the address of your account, and we set a new one.
        </p>
        <p className="text-muted">Change it in the settings of your account as soon as you are signed in.</p>
      </>
    ) : (
      <p>
        You cannot get a new one here yet: this website sends no emails, and there is no address for questions. It will
        be shown here.
      </p>
    )}
  </div>
)

function WhatHappens() {
  return (
    <Beside title="What happens then">
      <ol className="list-decimal space-y-3 pl-6 text-lg marker:text-muted">
        <li>An email with a link arrives. It works once, for 30 minutes.</li>
        <li>The link opens a page here, where you choose a new password.</li>
        <li>You are signed out everywhere, and sign in with the new password.</li>
      </ol>
      <p className="text-muted">Until then your old password goes on working.</p>
    </Beside>
  )
}
