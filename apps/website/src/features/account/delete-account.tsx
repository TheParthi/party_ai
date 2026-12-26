/** Leaving for good. What goes and what stays is said before the button, and the password is asked for. */
import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router'
import { z } from 'zod'
import { Button } from '@quickassist/ui/button'
import { Dialog, DialogFooter } from '@quickassist/ui/dialog'
import { Field, FormError } from '@quickassist/ui/field'
import { PasswordInput } from '@quickassist/ui/input'
import { formatDay } from '@quickassist/ui/lib/format'
import { Notice } from '@quickassist/ui/states'
import { To } from '@/components/links'
import { api } from '@/lib/api'
import { showProblems } from '@/lib/forms'
import { useCurrentUser } from '@/lib/session'
import { PRODUCTS } from '../site/api'
import { useAccount } from './api'
import { isTooLate, SignInAgain } from './sign-in-again'

const schema = (hasPassword: boolean) =>
  z.object({ password: hasPassword ? z.string().min(1, 'Enter your password.') : z.string() })

export function DeleteAccount() {
  const { role } = useCurrentUser()
  const [asking, setAsking] = useState(false)
  if (role !== 'USER') {
    return (
      <p className="max-w-md">
        This is the account of an administrator, and it cannot be deleted here. Another administrator can make it an
        ordinary account first, in the admin panel under Users.
      </p>
    )
  }
  return (
    <div className="max-w-md space-y-5">
      <p>
        Your conversations, pictures and settings are deleted, and your plans end. Nobody can bring them back. Orders
        stay in our books, without your name. <To to="/privacy#kept">See what is kept</To>
      </p>
      <Button variant="danger-outline" className="h-12 px-6" onClick={() => setAsking(true)}>
        Delete my account
      </Button>
      {asking && <DeleteDialog onClose={() => setAsking(false)} />}
    </div>
  )
}

function DeleteDialog({ onClose }: { onClose: () => void }) {
  const { email, has_password: hasPassword } = useCurrentUser()
  const [late, setLate] = useState(false)
  const navigate = useNavigate()
  const form = useForm({ resolver: zodResolver(schema(hasPassword)), defaultValues: { password: '' } })
  const { errors, isSubmitting } = form.formState

  const submit = form.handleSubmit(async (values) => {
    try {
      await api.post<void>('/auth/delete-account', hasPassword ? values : {})
      // That page ends the session here. If it ended first, this page would lead to the first one.
      await navigate('/deleted', { replace: true, state: { isDeleted: true } })
    } catch (error) {
      if (isTooLate(error)) return setLate(true)
      showProblems(form, error, { wrong_password: 'password' })
    }
  })

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !isSubmitting && onClose()}
      title="Delete your account?"
      description="Everything you wrote goes with it. Nobody can bring it back."
    >
      {late ? (
        <SignInAgain what="delete your account" />
      ) : (
        <form onSubmit={submit} noValidate className="space-y-5">
          <Losses />
          <input type="text" name="username" value={email} autoComplete="username" readOnly hidden />
          {hasPassword && (
            <Field label="Your password" error={errors.password?.message}>
              {(control) => (
                <PasswordInput
                  {...control}
                  {...form.register('password')}
                  autoComplete="current-password"
                  className="h-12"
                />
              )}
            </Field>
          )}
          <FormError message={errors.root?.message} />
          <DialogFooter>
            <Button type="submit" variant="danger" className="h-12 px-6" pending={isSubmitting}>
              Delete my account
            </Button>
            <Button className="h-12 px-6" disabled={isSubmitting} onClick={onClose}>
              Keep it
            </Button>
          </DialogFooter>
        </form>
      )}
    </Dialog>
  )
}

/** What was paid for and would be lost, and money that may be on its way. */
function Losses() {
  const account = useAccount().data
  const running = account?.access.filter(({ source, ends_at }) => source === 'PAID' && ends_at) ?? []
  const isPaying = account?.orders.some(({ status, payment_started_at }) => status === 'PENDING' && payment_started_at)
  if (running.length === 0 && !isPaying) return null
  return (
    <Notice tone="warning">
      <div className="space-y-2">
        {running.map(({ product, plan_name, ends_at }) => (
          <p key={product}>
            {plan_name} for the {PRODUCTS[product].inText} runs until {formatDay(ends_at!)}. It ends now, and the rest
            is not paid back.
          </p>
        ))}
        {isPaying && (
          <p>
            One order is waiting for its payment. If you have already paid, wait until the plan runs, then delete the
            account.
          </p>
        )}
      </div>
    </Notice>
  )
}
