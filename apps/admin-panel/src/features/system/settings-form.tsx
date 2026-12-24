import type { ReactNode } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Field, FormError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, type SelectOption } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useSaveSettings, type RuntimeSettings } from '@/features/settings/api'
import { showServerErrors } from '@/lib/forms'
import { formatNumber } from '@/lib/format'

type Key = keyof RuntimeSettings
type Common = { name: Key; label: string; hint?: ReactNode }

/** One setting. The limits are the same as in the backend, which checks them again. */
export type SettingField =
  | (Common & {
      kind: 'number'
      min: number
      max: number
      /** Digits allowed after the point. */
      decimals?: number
      /** Empty means "none" and is saved as null. */
      optional?: boolean
      prefix?: string
      suffix?: string
      placeholder?: string
    })
  | (Common & { kind: 'text'; max: number })
  /** One line. It may be empty. */
  | (Common & {
      kind: 'line'
      type: 'text' | 'email' | 'url' | 'tel'
      max: number
      placeholder?: string
    })
  /** Names with commas between them. */
  | (Common & { kind: 'list'; max: number })
  | (Common & { kind: 'choice'; options: SelectOption[] })
  | (Common & { kind: 'flag' })

/** Settings that belong together, with their own button to save them. */
export type SettingsGroup = {
  title: string
  description: string
  saveLabel: string
  fields: SettingField[]
}

type Values = Record<string, string>

const ON_OFF: SelectOption[] = [
  { value: 'true', label: 'On' },
  { value: 'false', label: 'Off' },
]

const ADDRESS = {
  email: {
    pattern: /^[^@\s]+@[^@\s]+\.[^@\s]+$/,
    message: 'Enter an email address, such as help@example.com.',
  },
  url: {
    pattern: /^https:\/\/[^\s/@]+(\/\S*)?$/,
    message: 'Enter a full address that begins with https://',
  },
  tel: {
    pattern: /^\+?\d[\d ()-]{5,}$/,
    message: 'Enter a phone number, such as +91 90000 00000.',
  },
  text: { pattern: /./, message: '' },
}

const NAME = /^[A-Za-z][\w+#./ -]{0,39}$/
const toNames = (text: string) =>
  text
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)

function rule(field: SettingField) {
  if (field.kind === 'list') {
    return z
      .string()
      .refine((text) => toNames(text).length > 0, 'Enter at least one name.')
      .refine((text) => toNames(text).length <= field.max, `Use at most ${field.max} names.`)
      .refine(
        (text) => toNames(text).every((name) => NAME.test(name)),
        'Separate the names with commas. Each starts with a letter.',
      )
      .refine(
        (text) => new Set(toNames(text).map((name) => name.toLowerCase())).size === toNames(text).length,
        'List each name once.',
      )
  }
  if (field.kind === 'text')
    return z
      .string()
      .trim()
      .max(field.max, `Use at most ${formatNumber(field.max)} characters.`)
  if (field.kind === 'line') {
    const { pattern, message } = ADDRESS[field.type]
    return z
      .string()
      .trim()
      .max(field.max, `Use at most ${formatNumber(field.max)} characters.`)
      .refine((value) => value === '' || pattern.test(value), message)
  }
  if (field.kind === 'choice' || field.kind === 'flag') return z.string().min(1)
  const { min, max, decimals = 0, optional } = field
  const pattern = decimals ? new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`) : /^\d+$/
  const range = `${decimals ? 'Enter a number' : 'Enter a whole number'} from ${formatNumber(min)} to ${formatNumber(max)}.`
  return z
    .string()
    .trim()
    .refine(
      (value) =>
        value === '' ? optional === true : pattern.test(value) && Number(value) >= min && Number(value) <= max,
      range,
    )
}

function toText(settings: RuntimeSettings, field: SettingField) {
  const value = settings[field.name]
  if (value === null || value === undefined) return ''
  if (Array.isArray(value)) return value.join(', ')
  return field.kind === 'number' ? String(Number(value)) : String(value)
}

function toValue(field: SettingField, text: string) {
  if (field.kind === 'flag') return text === 'true'
  if (field.kind === 'list') return toNames(text)
  if (field.kind !== 'number') return text
  if (text === '') return null
  return field.decimals ? text : Number(text)
}

type Props = {
  settings: RuntimeSettings
  fields: SettingField[]
  saveLabel: string
  /** What the change does, once it is saved. */
  saved?: string
}

/** Edits a group of system settings and sends only those that changed. */
export function SettingsForm({
  settings,
  fields,
  saveLabel,
  saved: done = 'Saved. It applies to the next request.',
}: Props) {
  const save = useSaveSettings()
  const read = (from: RuntimeSettings): Values =>
    Object.fromEntries(fields.map((field) => [field.name, toText(from, field)]))
  const form = useForm<Values>({
    resolver: zodResolver(z.object(Object.fromEntries(fields.map((field) => [field.name, rule(field)])))),
    defaultValues: read(settings),
  })
  const { errors, isDirty, isSubmitting, dirtyFields } = form.formState

  const submit = form.handleSubmit(async (values) => {
    const changes = fields
      .filter((field) => dirtyFields[field.name])
      .map((field) => [field.name, toValue(field, values[field.name] ?? '')])
    try {
      const saved = await save.mutateAsync(Object.fromEntries(changes) as Partial<RuntimeSettings>)
      form.reset(read(saved))
      toast.success(done)
    } catch (error) {
      showServerErrors(form, error)
    }
  })

  return (
    <form onSubmit={submit} noValidate className="max-w-md space-y-5">
      {fields.map((field) => (
        <Field key={field.name} label={field.label} hint={field.hint} error={errors[field.name]?.message}>
          {(control) =>
            field.kind === 'text' || field.kind === 'list' ? (
              <Textarea {...control} {...form.register(field.name)} rows={field.kind === 'text' ? 4 : 2} />
            ) : field.kind === 'choice' || field.kind === 'flag' ? (
              <Controller
                control={form.control}
                name={field.name}
                render={({ field: { value, onChange, onBlur } }) => (
                  <Select
                    {...control}
                    value={value ?? ''}
                    onValueChange={onChange}
                    onBlur={onBlur}
                    options={field.kind === 'flag' ? ON_OFF : field.options}
                  />
                )}
              />
            ) : field.kind === 'line' ? (
              <Input
                {...control}
                {...form.register(field.name)}
                type={field.type}
                placeholder={field.placeholder}
                autoComplete="off"
              />
            ) : (
              <Input
                {...control}
                {...form.register(field.name)}
                inputMode={field.decimals ? 'decimal' : 'numeric'}
                prefix={field.prefix}
                suffix={field.suffix}
                placeholder={field.placeholder}
                autoComplete="off"
                className="max-w-56"
              />
            )
          }
        </Field>
      ))}
      <FormError message={errors.root?.message} />
      <Button type="submit" variant="secondary" pending={isSubmitting} disabled={!isDirty}>
        {saveLabel}
      </Button>
    </form>
  )
}
