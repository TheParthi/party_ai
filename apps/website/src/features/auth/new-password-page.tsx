import { useEffect, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm, useWatch } from 'react-hook-form'
import { Link, useLocation, useNavigate } from 'react-router'
import { z } from 'zod'
import { Button } from '@quickassist/ui/button'
import { Field, FormError } from '@quickassist/ui/field'
import { PasswordInput } from '@quickassist/ui/input'
import { AnswerBox } from '@/components/answer-box'
import { FocusHere } from '@/components/focus-here'
import { api, ApiError } from '@/lib/api'
import { showProblems } from '@/lib/forms'
import { endSession, useSession } from '@/lib/session'
import { usePage } from '@/lib/use-page'
import { Columns } from './entrance'
import { Beside } from './reminder'
import { newPasswordSchema, passwordHint } from './schemas'

const schema = z.object({ new_password: newPasswordSchema })

/** The link from the email leads here. */
export function Component() {
  usePage('New password', 'Choose a new password for your Party account.', { unlisted: true })
  const token = useToken()
  const [used, setUsed] = useState<{ token: string; result: 'changed' | 'not-valid' }>()
  // Another link starts anew.
  const result = used?.token === token ? used.result : undefined
  return (
    <Columns
      title="New password"
      aside={
        token &&
        !result && (
          <Beside title="Then sign in again">
            <p className="text-lg">
              The new password signs you out everywhere: on this website, in the extension and in the Windows app.
            </p>
          </Beside>
        )
      }
    >
      {!token ? (
        <Again title="This link is not complete">
          The link is lost when this page is loaded again. Open it in the email once more, or ask for a new one.
        </Again>
      ) : result === 'changed' ? (
        <FocusHere>
          <Result title="Password changed" to="/signin" action="Sign in">
            Your new password works. Sign in with it.
          </Result>
        </FocusHere>
      ) : result === 'not-valid' ? (
        <FocusHere>
          <Again title="This link no longer works">A link works once, and for 30 minutes.</Again>
        </FocusHere>
      ) : (
        <Choose key={token} token={token} onUsed={(result) => setUsed({ token, result })} />
      )}
    </Columns>
  )
}

/** The secret stands behind the # of the address. It is taken out at once, so that it stays in no history. */
function useToken() {
  const { hash, pathname } = useLocation()
  const navigate = useNavigate()
  const [token, setToken] = useState('')
  const given = hash.slice(1)
  if (given && given !== token) setToken(given)
  useEffect(() => {
    if (given) void navigate(pathname, { replace: true })
  }, [given, navigate, pathname])
  return token
}

type ChooseProps = { token: string; onUsed: (result: 'changed' | 'not-valid') => void }

function Choose({ token, onUsed }: ChooseProps) {
  const isSignedIn = useSession().status === 'signed-in'
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { new_password: '' } })
  const { errors, isSubmitting } = form.formState
  const password = useWatch({ control: form.control, name: 'new_password' })

  const submit = form.handleSubmit(async (values) => {
    try {
      await api.post<void>('/auth/reset-password', { token, ...values })
      onUsed('changed')
      if (isSignedIn) endSession()
    } catch (error) {
      if (error instanceof ApiError && error.code === 'link_not_valid') onUsed('not-valid')
      else showProblems(form, error)
    }
  })

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Field
        label="New password"
        error={errors.new_password?.message}
        hint={!errors.new_password && passwordHint(password)}
      >
        {(control) => (
          <PasswordInput
            {...control}
            {...form.register('new_password')}
            what="new password"
            autoComplete="new-password"
            className="h-12"
          />
        )}
      </Field>
      <FormError message={errors.root?.message} />
      <Button type="submit" variant="primary" pending={isSubmitting} className="h-13 w-full text-base">
        Save the new password
      </Button>
    </form>
  )
}

type ResultProps = { title: string; children: string; to: string; action: string }

const Result = ({ title, children, to, action }: ResultProps) => (
  <AnswerBox title={title}>
    <div className="space-y-4 px-5 pt-4 pb-5">
      <p className="text-lg font-medium">{children}</p>
      <Button asChild variant="primary" className="h-12 px-6">
        <Link to={to}>{action}</Link>
      </Button>
    </div>
  </AnswerBox>
)

const Again = (props: Pick<ResultProps, 'title' | 'children'>) => (
  <Result {...props} to="/forgot-password" action="Ask for a new link" />
)
