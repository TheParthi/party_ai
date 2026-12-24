import type { RuntimeSettings } from '@/features/settings/api'
import type { SettingsGroup } from '@/features/system/settings-form'

/** What the website says about you and about the way in. */
export const WEBSITE_SETTINGS: SettingsGroup[] = [
  {
    title: 'Who runs Party',
    description: 'Shown to everybody under Contact and About, in the terms, on receipts and at the foot of every page.',
    saveLabel: 'Save who runs Party',
    fields: [
      {
        kind: 'line',
        type: 'text',
        name: 'business_name',
        label: 'Your name or the name of your business',
        hint: 'As it is in your bank account or on your registration. People pay this name.',
        max: 120,
      },
      {
        kind: 'text',
        name: 'business_address',
        label: 'Postal address',
        max: 400,
      },
      {
        kind: 'line',
        type: 'email',
        name: 'support_email',
        label: 'Email address for questions',
        placeholder: 'help@example.com',
        max: 254,
      },
      {
        kind: 'line',
        type: 'tel',
        name: 'support_phone',
        label: 'Phone number',
        placeholder: '+91 90000 00000',
        max: 30,
      },
      {
        kind: 'line',
        type: 'text',
        name: 'complaints_person',
        label: 'Who takes complaints',
        hint: 'The name of a person. The website calls them your grievance officer, and promises a first reply within 48 hours and an end within a month.',
        max: 120,
      },
    ],
  },
  {
    title: 'Refunds',
    description: 'You decide about each case, and send the money back in the dashboard of Razorpay.',
    saveLabel: 'Save refunds',
    fields: [
      {
        kind: 'number',
        name: 'refund_days',
        label: 'Days to ask for a refund',
        hint: 'After paying, when Party does not do what the website says and you cannot repair it.',
        min: 1,
        max: 90,
        suffix: 'days',
      },
    ],
  },
  {
    title: 'The way in',
    description: 'Who can make an account, and where the extension comes from.',
    saveLabel: 'Save the way in',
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

/** What the pages of the website have to do without, in words. */
export function missingFrom(settings: RuntimeSettings) {
  const wanted: [string, string][] = [
    [settings.business_name, 'your name'],
    [settings.business_address, 'your postal address'],
    [settings.support_email, 'an email address'],
    [settings.support_phone, 'a phone number'],
    [settings.complaints_person, 'somebody who takes complaints'],
  ]
  return wanted.filter(([entered]) => !entered).map(([, words]) => words)
}
