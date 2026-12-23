import { act, render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { followOtherPages, restoreSession } from '@/api/session'
import type { AssistantConfig } from '@/shared/ready'
import type { IntentBody } from '@/shared/intents'
import { sendIntent } from '~/shared/intents'
import { Panel } from '@/panel/panel'
import { followSession } from '@/panel/workspace'
import { TAB } from './chrome'
import { json, type Server } from './server'

export const ASK = 'POST /answer/text/stream'
const LIMITS = { max_image_megabytes: 5, max_images_per_message: 4, image_retention_days: 7, conversation_retention_days: null, speech: null, coding_languages: ['Java', 'Python', 'Go'] }
export const config = (change: Partial<AssistantConfig> = {}) =>
  json({ version: '0.4.0', ai_enabled: true, ready: ['GENERAL_TEXT'], max_message_chars: 1_000, max_context_chars: 1_500, ...LIMITS, ...change })
export const page = (items: unknown[], total = items.length, offset = 0) => json({ items, total, limit: 30, offset })

// Loaded on demand in the panel. The first load takes seconds on a busy computer, which is not what tests wait for.
beforeAll(async () => {
  await Promise.all([import('@/panel/conversation/markdown'), import('@/panel/conversation/math-block')])
}, 60_000)

/** The panel as its own page starts it. Add replies to `server` before calling this. */
export async function renderPanel(server: Server, answers: { config?: Response } = {}) {
  server.on('GET /assistant/config', answers.config ?? config())
  followOtherPages()
  onTestFinished(followSession())
  // The address Chrome gives to the panel of this tab.
  history.replaceState(null, '', `?tab=${TAB.id}`)
  const user = userEvent.setup()
  await restoreSession()
  render(<Panel />)
  return user
}

export const intent = (body: IntentBody) => act(() => sendIntent(TAB.id!, body))
