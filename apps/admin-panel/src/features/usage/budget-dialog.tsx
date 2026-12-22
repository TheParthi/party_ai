import { zodResolver } from '@hookform/resolvers/zod'
import { Plus, X } from 'lucide-react'
import { Controller, useFieldArray, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Combobox } from '@/components/ui/combobox'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { Field, FormError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { useUsers } from '@/features/users/api'
import { showServerErrors } from '@/lib/forms'
import { useSaveBudgets, type Budget, type BudgetInput } from './api'

type Props = { budgets: Budget[]; open: boolean; onOpenChange: (open: boolean) => void }

export function BudgetDialog({ budgets, open, onOpenChange }: Props) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Change budgets"
      description="A request is refused when it could pass a limit. New limits apply to the next request."
    >
      <BudgetForm budgets={budgets} onDone={() => onOpenChange(false)} />
    </Dialog>
  )
}

const AMOUNT = /^\d{1,8}(\.\d{1,2})?$/
const optionalAmount = z
  .string()
  .trim()
  .refine((value) => value === '' || AMOUNT.test(value), 'Enter an amount in rupees, such as 500.')

const schema = z
  .object({
    global_monthly: optionalAmount,
    global_daily: optionalAmount,
    user_monthly: optionalAmount,
    user_daily: optionalAmount,
    warning: z
      .string()
      .trim()
      .regex(/^([1-9]\d?|100)$/, 'Enter a whole number from 1 to 100.'),
    personal: z.array(
      z.object({
        user_id: z.string().min(1, 'Choose a user.'),
        period: z.enum(['MONTHLY', 'DAILY']),
        amount: z.string().trim().regex(AMOUNT, 'Enter an amount.'),
      }),
    ),
  })
  .superRefine(({ personal }, context) => {
    personal.forEach((row, index) => {
      const first = personal.findIndex((other) => other.user_id === row.user_id && other.period === row.period)
      if (row.user_id && first < index) {
        context.addIssue({
          code: 'custom',
          path: ['personal', index, 'user_id'],
          message: 'This user already has a limit for this period.',
        })
      }
    })
  })
type Values = z.infer<typeof schema>

const SLOTS = [
  { name: 'global_monthly', scope: 'GLOBAL', period: 'MONTHLY', label: 'A month' },
  { name: 'global_daily', scope: 'GLOBAL', period: 'DAILY', label: 'A day' },
  { name: 'user_monthly', scope: 'USER_DEFAULT', period: 'MONTHLY', label: 'A month' },
  { name: 'user_daily', scope: 'USER_DEFAULT', period: 'DAILY', label: 'A day' },
] as const

const PERIODS = [
  { value: 'MONTHLY', label: 'A month' },
  { value: 'DAILY', label: 'A day' },
] as const

function BudgetForm({ budgets, onDone }: { budgets: Budget[]; onDone: () => void }) {
  const save = useSaveBudgets()
  const users = useUsers({ search: '', role: '', status: 'ACTIVE', limit: 100, offset: 0 })
  const find = (scope: Budget['scope'], period: Budget['period'], userId: string | null = null) =>
    budgets.find((budget) => budget.scope === scope && budget.period === period && budget.user_id === userId)
  const amountOf = (budget: Budget | undefined) => (budget ? String(Number(budget.amount)) : '')
  const warning = String(budgets[0]?.warning_threshold_percent ?? 80)

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      global_monthly: amountOf(find('GLOBAL', 'MONTHLY')),
      global_daily: amountOf(find('GLOBAL', 'DAILY')),
      user_monthly: amountOf(find('USER_DEFAULT', 'MONTHLY')),
      user_daily: amountOf(find('USER_DEFAULT', 'DAILY')),
      warning,
      personal: budgets
        .filter((budget) => budget.scope === 'USER')
        .map((budget) => ({ user_id: budget.user_id ?? '', period: budget.period, amount: amountOf(budget) })),
    },
  })
  const rows = useFieldArray({ control: form.control, name: 'personal' })
  const { errors, isDirty, isSubmitting } = form.formState

  // Emails of people who already have a limit are known even when they are not in the list of active users.
  const people = new Map((users.data?.items ?? []).map((user) => [user.id, `${user.full_name}, ${user.email}`]))
  for (const { user_id, user_email } of budgets) if (user_id && !people.has(user_id)) people.set(user_id, user_email ?? user_id)
  const options = [...people].map(([value, label]) => ({ value, label }))

  const submit = form.handleSubmit(async (values) => {
    const limit = (scope: Budget['scope'], period: Budget['period'], amount: string, userId: string | null = null): BudgetInput => {
      const existing = find(scope, period, userId)
      return {
        scope,
        period,
        amount,
        user_id: userId,
        // Leave what this form did not change as it is.
        warning_threshold_percent:
          existing && values.warning === warning ? existing.warning_threshold_percent : Number(values.warning),
        is_enabled: existing && amountOf(existing) === amount ? existing.is_enabled : true,
      }
    }
    try {
      await save.mutateAsync([
        ...SLOTS.filter((slot) => values[slot.name] !== '').map((slot) => limit(slot.scope, slot.period, values[slot.name])),
        ...values.personal.map((row) => limit('USER', row.period, row.amount, row.user_id)),
      ])
      toast.success('Budgets saved')
      onDone()
    } catch (error) {
      showServerErrors(form, error)
    }
  })

  const slot = ({ name, label }: (typeof SLOTS)[number]) => (
    <Field key={name} label={label} error={errors[name]?.message}>
      {(control) => (
        <Input {...control} {...form.register(name)} prefix="₹" inputMode="decimal" placeholder="No limit" autoComplete="off" />
      )}
    </Field>
  )

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <fieldset>
        <legend className="mb-2 font-medium">Everyone together</legend>
        <div className="grid gap-4 sm:grid-cols-2">{SLOTS.slice(0, 2).map(slot)}</div>
      </fieldset>
      <fieldset className="border-t pt-4">
        <legend className="float-left mb-2 w-full font-medium">Each user</legend>
        <div className="clear-both grid gap-4 sm:grid-cols-2">{SLOTS.slice(2).map(slot)}</div>
      </fieldset>
      <fieldset className="border-t pt-4">
        <legend className="float-left w-full font-medium">Limits for one person</legend>
        <p className="clear-both mb-3 text-sm text-muted">Replaces the limit for each user, for that person only.</p>
        <div className="space-y-4">
          {rows.fields.map((row, index) => {
            const problems = errors.personal?.[index]
            return (
              <div key={row.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-3 rounded-control bg-sunken p-3">
                <Field label="User" error={problems?.user_id?.message} className="col-span-3">
                  {(control) => (
                    <Controller
                      control={form.control}
                      name={`personal.${index}.user_id`}
                      render={({ field }) => (
                        <Combobox
                          {...control}
                          value={field.value}
                          onValueChange={field.onChange}
                          onBlur={field.onBlur}
                          options={options}
                          placeholder={users.isPending ? 'Loading users' : 'Search a name or email'}
                          noMatch={users.error ? 'The users could not be loaded.' : 'No active user matches.'}
                        />
                      )}
                    />
                  )}
                </Field>
                <Field label="Amount" error={problems?.amount?.message}>
                  {(control) => (
                    <Input {...control} {...form.register(`personal.${index}.amount`)} prefix="₹" inputMode="decimal" autoComplete="off" />
                  )}
                </Field>
                <Field label="Period">
                  {(control) => (
                    <Controller
                      control={form.control}
                      name={`personal.${index}.period`}
                      render={({ field }) => (
                        <Select {...control} value={field.value} onValueChange={field.onChange} onBlur={field.onBlur} options={PERIODS} />
                      )}
                    />
                  )}
                </Field>
                <Button
                  variant="ghost"
                  size="icon"
                  className="mt-7"
                  aria-label={`Remove limit ${index + 1}`}
                  onClick={() => rows.remove(index)}
                >
                  <X aria-hidden />
                </Button>
              </div>
            )
          })}
          <Button size="sm" onClick={() => rows.append({ user_id: '', period: 'MONTHLY', amount: '' })}>
            <Plus aria-hidden />
            Add a limit for one person
          </Button>
        </div>
      </fieldset>
      <div className="border-t pt-4">
        <Field label="Warn when used" hint="Shown on the overview and here. Requests continue until the limit." error={errors.warning?.message}>
          {(control) => (
            <Input {...control} {...form.register('warning')} inputMode="numeric" suffix="%" className="max-w-28" autoComplete="off" />
          )}
        </Field>
      </div>
      <FormError message={errors.root?.message} />
      <DialogFooter>
        <Button type="submit" variant="primary" pending={isSubmitting} disabled={!isDirty}>
          Save budgets
        </Button>
        <Button onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
      </DialogFooter>
    </form>
  )
}
