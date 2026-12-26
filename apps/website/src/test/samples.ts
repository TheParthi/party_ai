/** What the backend answers, as small as it can be. */
import type { Schema } from '@quickassist/shared-types'

type Kind = Schema<'AllowanceKind'>

export function plan(changes: Partial<Schema<'PlanOut'>> = {}): Schema<'PlanOut'> {
  return {
    id: 'plan-pro',
    product: 'EXTENSION',
    name: 'Pro',
    description: '',
    is_free: false,
    is_public: true,
    is_recommended: false,
    price: '199.00',
    period_days: 30,
    text_limit: 1500,
    image_limit: 300,
    audio_minutes: 300,
    position: 1,
    ...changes,
  }
}

export const freePlan = (changes: Partial<Schema<'PlanOut'>> = {}) =>
  plan({
    id: 'plan-free',
    name: 'Free',
    is_free: true,
    price: '0.00',
    text_limit: 20,
    image_limit: 5,
    audio_minutes: 15,
    position: 0,
    ...changes,
  })

/** The bytes of "hello", and their SHA-256. */
export const FILE = 'hello'
const SHA256 = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'

export const download = (platform: Schema<'DownloadPlatform'>): Schema<'DownloadOut'> => ({
  product: platform === 'WINDOWS' ? 'DESKTOP' : 'EXTENSION',
  platform,
  version: '0.15.1',
  file_name: platform === 'WINDOWS' ? 'Party-Setup-0.15.1.exe' : `party-${platform.toLowerCase()}-0.15.1.zip`,
  size: FILE.length,
  sha256: SHA256,
})

type SiteChanges = Partial<Omit<Schema<'PublicSite'>, 'products'>> & {
  extension?: Partial<Schema<'PublicProduct'>>
  desktop?: Partial<Schema<'PublicProduct'>>
}

export const site = ({ extension, desktop, ...changes }: SiteChanges = {}): Schema<'PublicSite'> => ({
  signup_enabled: true,
  password_links: true,
  google_sign_in: true,
  online_payment: 'OFF',
  website_url: 'https://party.example',
  business_name: 'Asha Rao Software',
  business_address: '12 Lake Road\nChennai 600001',
  support_email: 'help@party.example',
  support_phone: '+91 98765 43210',
  complaints_person: 'Meera Nair',
  refund_days: 7,
  conversation_days: null,
  image_days: 7,
  ai_providers: ['Google Gemini', 'Groq'],
  products: [
    {
      product: 'EXTENSION',
      free_for_all: false,
      plans: [freePlan(), plan()],
      downloads: [download('CHROME'), download('EDGE')],
      store_url: '',
      ...extension,
    },
    {
      product: 'DESKTOP',
      free_for_all: false,
      plans: [
        freePlan({ id: 'desk-free', product: 'DESKTOP' }),
        plan({ id: 'desk-pro', product: 'DESKTOP', price: '499.00' }),
      ],
      downloads: [download('WINDOWS')],
      store_url: '',
      ...desktop,
    },
  ],
  ...changes,
})

export function user(changes: Partial<Schema<'UserOut'>> = {}): Schema<'UserOut'> {
  return {
    id: 'user-1',
    email: 'asha@example.com',
    full_name: 'Asha Rao',
    role: 'USER',
    status: 'ACTIVE',
    theme: 'SYSTEM',
    preferences: {
      response_style: 'BALANCED',
      target_language: 'English',
      keep_images: false,
      programming_language: null,
      detect_programming_language: true,
      code_level: null,
      custom_instructions: '',
      field: '',
      background: '',
    },
    last_login_at: null,
    has_password: true,
    created_at: '2026-12-01T06:00:00Z',
    ...changes,
  }
}

export const tokens = (who = user()): Schema<'TokenResponse'> => ({
  access_token: 'access-1',
  token_type: 'bearer',
  expires_in: 900,
  user: who,
})

export const allowance = (
  kind: Kind,
  used: number,
  limit: number | null,
  changes: Partial<Schema<'Allowance'>> = {},
): Schema<'Allowance'> => ({ kind, used, limit, extra: 0, runs_out_at: null, ...changes })

/** The free plan, with nothing used. Listening is in seconds. */
export const access = (changes: Partial<Schema<'ProductAccess'>> = {}): Schema<'ProductAccess'> => ({
  product: 'EXTENSION',
  source: 'FREE',
  plan_name: 'Free',
  allowances: [allowance('TEXT', 0, 20), allowance('IMAGE', 0, 5), allowance('AUDIO', 0, 900)],
  renews_at: '2027-01-11T06:00:00Z',
  ends_at: null,
  ...changes,
})

export const order = (changes: Partial<Schema<'OrderOut'>> = {}): Schema<'OrderOut'> => ({
  id: 'order-1',
  created_at: '2026-12-23T06:00:00Z',
  status: 'PENDING',
  product: 'EXTENSION',
  plan_name: 'Pro',
  price: '199.00',
  period_days: 30,
  reference: '',
  settled_at: null,
  payment_started_at: null,
  razorpay_payment_id: null,
  ...changes,
})

export const account = (changes: Partial<Schema<'Account'>> = {}): Schema<'Account'> => ({
  access: [access(), access({ product: 'DESKTOP' })],
  orders: [],
  support_email: 'help@party.example',
  payment_note: 'Pay to party@bank and write your email in the note.',
  ...changes,
})
