import type { SettingsGroup } from '@/features/system/settings-form'

export const PAYING_DIRECTLY: SettingsGroup = {
  title: 'Paying you directly',
  description:
    'Only while nobody can pay on the website: people order a plan and pay you, and it starts when you confirm the payment under Orders.',
  saveLabel: 'Save how to pay',
  fields: [
    {
      kind: 'text',
      name: 'payment_note',
      label: 'How to pay you',
      hint: 'Shown to people after they order, for example your UPI address and what to write in the note.',
      max: 600,
    },
  ],
}
