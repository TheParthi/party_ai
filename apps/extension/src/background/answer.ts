/**
 * Writes the answer that is shown beside the selected text. The content script never sees a token: it sends the text
 * over a port, and gets the words of the answer back. Closing the port stops the answer.
 */
import type { Schema } from '@quickassist/shared-types'
import { ApiError, apiUrl, configureHttp, readJson, send, toApiError } from '@ui/lib/http'
import { createEventParser, dispatch } from '@/api/events'
import { CODE_ACTIONS } from '@/shared/code-actions'
import type { Auth } from '@/platform'
import type { CapturedImage, SelectedText, SelectionAction } from '@/shared/intents'
import { logError } from '@/shared/log'
import type { AssistantConfig } from '@/shared/ready'
import { renewSession } from '~/api/tokens'
import { readMessage, type AnswerEvent } from '~/shared/messages'
import { getAuth, getLocal } from '~/shared/storage'
import { findPicture, forgetPicture } from './picture'

type Action = Exclude<SelectionAction, 'ASK'>
/** Characters. The server shortens what is still too long for the model. */
const MAX_TEXT = 20_000

/** The same requests as the panel makes in `panel/compose.ts`. */
export function requestFor(action: Action, { text, title, url, surrounding = '' }: SelectedText, preferences: Schema<'UserOut'>['preferences']) {
  const source = { kind: 'SELECTION', text: text.slice(0, MAX_TEXT), title, url, surrounding }
  if (action === 'ANSWER') return { path: '/answer/auto', body: { message: '', source, stream: true } }
  if (action === 'SOLVE') {
    const body = { action, message: '', source, language: preferences.programming_language, stream: true, code_only: false, error_output: '' }
    return { path: CODE_ACTIONS.SOLVE.path, body }
  }
  if (action === 'DEBUG') {
    return { path: CODE_ACTIONS.DEBUG.path, body: { message: '', source: { ...source, kind: 'CODE' }, language: null, stream: true, error_output: '' } }
  }
  return { path: '/answer/text/stream', body: { action, message: '', source } }
}

/** A picture is answered like the question it shows. */
const aboutPicture = ({ dataUrl, name }: CapturedImage) => ({
  path: '/answer/image',
  body: { action: 'QUESTION', message: '', images: [{ data: dataUrl, name }], stream: true },
})
type Request = (preferences: Schema<'UserOut'>['preferences']) => { path: string; body: object }

class SignInNeeded extends Error {}

async function currentAuth(renew = false): Promise<Auth> {
  const known = renew ? null : await getAuth()
  if (known) return known
  if ((await getLocal()).csrfToken === null) throw new SignInNeeded()
  const reply = await renewSession()
  const auth = await getAuth()
  if (reply.ok && auth) return auth
  if (!reply.ok && reply.status !== undefined && ![401, 403, 409].includes(reply.status)) throw new ApiError(reply.status, reply.code ?? '', reply.problem)
  throw new SignInNeeded()
}

/** Asks again with a new token when the backend refuses the one in use. */
async function asUser(ask: (auth: Auth) => Promise<Response>) {
  configureHttp({ origin: (await getLocal()).backendUrl, credentials: 'include' })
  const response = await ask(await currentAuth())
  return response.status === 401 ? ask(await currentAuth(true)) : response
}

/** The address comes from the backend each time: it is the only one who knows where its website is. */
export async function openPlans() {
  const response = await asUser(({ accessToken }) => send(apiUrl('/assistant/config'), { headers: { Authorization: `Bearer ${accessToken}` } }))
  const { website_url } = await readJson<AssistantConfig>(response)
  if (!/^https?:\/\//.test(website_url)) throw new Error('The server has no website.')
  await chrome.tabs.create({ url: `${website_url}/pricing` })
}

async function write(request: Request, signal: AbortSignal, tell: (event: AnswerEvent) => void) {
  const response = await asUser(({ accessToken, user }) => {
    const { path, body } = request(user.preferences)
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` }
    return send(apiUrl(path), { method: 'POST', signal, headers, body: JSON.stringify(body) })
  })
  if (!response.ok) throw await toApiError(response)
  const parse = createEventParser()
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) throw new ApiError(0, 'interrupted', 'The connection broke before the answer was complete.')
    for (const event of parse(value)) {
      const finished = dispatch(event, { onStart: () => undefined, onText: (text) => tell({ type: 'text', text }) })
      if (finished) return tell({ type: 'done', conversation: finished.conversation_id ?? null, cut: finished.finish_reason === 'length' })
    }
  }
}

async function writeAboutPicture(tabId: number, signal: AbortSignal, tell: (event: AnswerEvent) => void) {
  const picture = await findPicture(tabId)
  if (!picture) throw new ApiError(0, 'no_picture', 'The picture is no longer here. Capture it again.')
  await write(() => aboutPicture(picture), signal, tell)
  await forgetPicture(tabId)
}

export function answerOverPort(port: chrome.runtime.Port) {
  const running = new AbortController()
  let begun = false
  port.onDisconnect.addListener(() => running.abort())
  port.onMessage.addListener((value: unknown) => {
    // Later messages only keep the service worker awake while the model thinks.
    if (begun) return
    const message = port.sender && readMessage(value, port.sender)
    const isSelection = message?.type === 'selection' && message.action !== 'ASK'
    if (!isSelection && message?.type !== 'picture') return port.disconnect()
    begun = true
    const tell = (event: AnswerEvent) => !running.signal.aborted && port.postMessage(event)
    const { signal } = running
    const writing = isSelection
      ? write((preferences) => requestFor(message.action as Action, message.selection, preferences), signal, tell)
      : writeAboutPicture(port.sender!.tab!.id!, signal, tell)
    writing.catch((error: unknown) => {
      if (running.signal.aborted) return
      if (error instanceof SignInNeeded) return tell({ type: 'error', help: 'sign-in', message: 'Sign in to Party first.' })
      if (error instanceof ApiError) return tell({ type: 'error', help: error.code === 'allowance_used' ? 'plans' : 'retry', message: error.message })
      logError('answer', error)
      tell({ type: 'error', help: 'retry', message: 'Something went wrong in Party. Try again.' })
    })
  })
}
