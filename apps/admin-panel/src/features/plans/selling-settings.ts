import type { SettingField } from '@/features/system/settings-form'

type Group = {
  title: string
  description: string
  saveLabel: string
  fields: SettingField[]
}

/** What the website needs to know besides the plans. */
export const SELLING_SETTINGS: Group[] = [
  {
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
      {
        kind: 'line',
        type: 'email',
        name: 'support_email',
        label: 'Email address for questions',
        hint: 'Shown to everybody on the website. Without it, people have no way to reach you.',
        placeholder: 'help@example.com',
        max: 254,
      },
    ],
  },
  {
    title: 'Website',
    description: 'Who can make an account, and where the extension comes from.',
    saveLabel: 'Save website settings',
    fields: [
      {
        kind: 'flag',
        name: 'signup_enabled',
        label: 'New accounts',
        hint: 'Off means that only you can add people, under Users.',
      },
      {
        kind: 'line',
        type: 'url',
        name: 'extension_store_url',
        label: 'Page in the Chrome Web Store',
        hint: 'As soon as it is set, the website sends people there instead of giving them a file.',
        placeholder: 'https://chromewebstore.google.com/detail/…',
        max: 300,
      },
    ],
  },
]
