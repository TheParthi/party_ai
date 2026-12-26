import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { chromeMock } from '~/test/chrome'
import { ASK, config, intent, renderPanel } from '~/test/render-panel'
import { answerEvents, event, events, json, problem, Server, signedInServer, tokens, USER } from '~/test/server'
import { chat } from '@/panel/chat'

const PRO = { id: '11111111-0000-4000-8000-000000000001', product: 'EXTENSION', name: 'Pro', description: '', price: '499.00', is_free: false, is_recommended: true, period_days: 30, text_limit: 500, image_limit: 100, audio_minutes: 300 }
const selection = { text: 'Text from the page', title: 'A page', url: 'https://example.com' }
const field = () => screen.findByRole('textbox')
let server: Server
type Body = { message: string; action?: string; source?: Record<string, string>; conversation_id: string | null }
const bodies = () => server.sent('/answer/text/stream').map((request) => request.body as Body)
const asked = () => bodies().map(({ message }) => message)

describe('signing in', () => {
  beforeEach(() => {
    server = new Server()
  })

  it('explains what is wrong, then opens the assistant', async () => {
    server.on('POST /auth/login', problem(401, 'invalid_credentials', 'The email or password is not correct.'), tokens())
    const user = await renderPanel(server)
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(/Enter your email/)
    expect(screen.getByLabelText('Email')).toHaveFocus()
    // Where an account can be made is asked. Nothing that was typed is sent.
    expect(server.requests.map(({ method, path }) => `${method} ${path}`)).toEqual(['GET /public/site'])
    await user.type(screen.getByLabelText('Email'), USER.email)
    await user.type(screen.getByLabelText('Password'), 'a password{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('not correct')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await field()).toHaveFocus()
  })

  it('goes to the website for Google, and opens the assistant once the person has agreed there', async () => {
    const website = 'https://party.example'
    server
      .on('GET /public/site', json({ google_sign_in: true, signup_enabled: true, website_url: website }))
      .on('POST /auth/browser', json({ secret: 'a-secret', url: `${website}/connect/1`, code: 'KX4-9TP', expires_in: 600 }, 201))
      .on('POST /auth/browser/finish', problem(409, 'not_confirmed'), tokens())
    const user = await renderPanel(server)
    await user.click(await screen.findByRole('button', { name: 'Continue with Google' }))
    expect(await screen.findByText('KX4-9TP')).toBeInTheDocument()
    expect(chromeMock().tabs.create).toHaveBeenCalledWith({ url: `${website}/connect/1`, openerTabId: 7 })
    expect(document.body).not.toHaveTextContent('a-secret')
    expect(await screen.findByRole('tab', { name: 'Text' }, { timeout: 8_000 })).toBeInTheDocument()
    expect(await chrome.storage.session.get('signIn')).toEqual({})
  })

  it('names an unreachable server and lets the address be changed', async () => {
    server.on('POST /auth/login', () => {
      throw new TypeError('offline')
    })
    const user = await renderPanel(server)
    await user.type(screen.getByLabelText('Email'), USER.email)
    await user.type(screen.getByLabelText('Password'), 'a password{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be reached')
    await user.click(screen.getByRole('button', { name: 'Change the server' }))
    const address = screen.getByLabelText('Server address')
    await user.clear(address)
    await user.type(address, 'http://example.com{Enter}')
    expect(address).toHaveAccessibleDescription(/Use https/)
    await user.clear(address)
    await user.type(address, 'https://assistant.example.com{Enter}')
    expect(await screen.findByText('assistant.example.com')).toBeInTheDocument()
    expect(chromeMock().permissions.request).toHaveBeenCalledWith({ origins: ['https://assistant.example.com/*'] })
  })

  it('offers to try again when the server is away', async () => {
    server = await signedInServer()
    server.on(
      'POST /auth/refresh',
      () => {
        throw new TypeError('offline')
      },
      tokens(),
    )
    const user = await renderPanel(server)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await field()).toBeInTheDocument()
  })
})

describe('asking', () => {
  beforeEach(async () => {
    server = await signedInServer()
  })

  it('sends with Enter, but not with Shift+Enter or while an input method is open', async () => {
    server.on(ASK, events(...answerEvents('An **answer**.')))
    const user = await renderPanel(server)
    await user.type(await field(), 'One{Shift>}{Enter}{/Shift}two')
    fireEvent.keyDown(await field(), { key: 'Enter', isComposing: true })
    expect(asked()).toEqual([])
    await user.keyboard('{Enter}')
    expect((await screen.findByText('answer')).tagName).toBe('STRONG')
    expect(asked()).toEqual(['One\ntwo'])
    expect(await field()).toHaveValue('')
    expect(screen.getByText('The answer is complete')).toHaveAttribute('role', 'status')
    expect(screen.getByText('Small model')).toBeInTheDocument()
  })

  it('gives the question back when it fails, and can send it again', async () => {
    server.on(ASK, problem(503, 'ai_unavailable', 'No model is available.'), events(...answerEvents('It works.')))
    const user = await renderPanel(server)
    await user.type(await field(), 'Hello{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('No model is available.')
    expect(await field()).toHaveValue('Hello')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('It works.')).toBeInTheDocument()
    expect(await field()).toHaveValue('')
    expect(asked()).toEqual(['Hello', 'Hello'])
  })

  it('stops an answer and says that it is not whole', async () => {
    const [start, delta] = answerEvents('The first part') as [string, string]
    server.on(ASK, () => {
      let controller: ReadableStreamDefaultController<Uint8Array>
      const body = new ReadableStream<Uint8Array>({
        start: (c) => {
          controller = c
          c.enqueue(new TextEncoder().encode(start + delta))
        },
      })
      // The browser breaks the body when the request is aborted; the stand-in for fetch does not.
      const stop = chat.stop
      vi.spyOn(chat, 'stop').mockImplementation(() => {
        stop()
        controller.error(new DOMException('Aborted', 'AbortError'))
      })
      return new Response(body)
    })
    const user = await renderPanel(server)
    await user.type(await field(), 'Hello{Enter}')
    await screen.findByText('The first part')
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    expect(await screen.findByText('Stopped before the end')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(await field()).toHaveFocus()
  })

  it('offers a new version of the last answer only', async () => {
    server.on(ASK, events(...answerEvents('First.')), events(...answerEvents('Second.')))
    const user = await renderPanel(server)
    await user.type(await field(), 'One{Enter}')
    await screen.findByText('First.')
    await user.type(await field(), 'Two{Enter}')
    await screen.findByText('Second.')
    server.on(`POST /conversations/${chat.get().conversationId}/regenerate`, events(...answerEvents('Third.')))
    await user.click(await screen.findByRole('button', { name: 'Write the answer again' }))
    expect(await screen.findByText('Third.')).toBeInTheDocument()
    expect(screen.queryByText('Second.')).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Copy the answer' })).toHaveLength(2)
  })

  it('keeps part of an answer that broke off, with the reason', async () => {
    const [start, delta] = answerEvents('Half') as [string, string]
    server.on(ASK, events(start, delta, event('error', { code: 'x', message: 'The model stopped.', request_id: 'r' })))
    const user = await renderPanel(server)
    await user.type(await field(), 'Hello{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('The model stopped.')
    expect(screen.getByText('Half')).toBeInTheDocument()
    expect(await field()).toHaveValue('')
  })

  it('counts only near the limit, and does not send more', async () => {
    const user = await renderPanel(server, { config: config({ max_message_chars: 510 }) })
    await waitFor(() => expect(server.sent('/assistant/config')).toHaveLength(1))
    await user.type(await field(), 'short')
    expect(await field()).toHaveAccessibleDescription('505 characters left')
    expect(screen.getByText('505 characters left')).toHaveClass('hidden')
    await user.click(await field())
    await user.paste('x'.repeat(520))
    expect(screen.getByText('This is 15 characters too long to send.')).not.toHaveClass('hidden')
    await user.keyboard('{Enter}')
    expect(asked()).toEqual([])
  })
})

describe('what the user did on the page', () => {
  beforeEach(async () => {
    server = await signedInServer()
    server.on(ASK, events(...answerEvents('Done.')))
  })

  it('attaches selected text for Ask, and sends nothing before the question', async () => {
    const user = await renderPanel(server)
    await field()
    await intent({ kind: 'selection', action: 'ASK', selection })
    expect(await screen.findByText(selection.text)).toBeInTheDocument()
    expect(screen.getByText('From A page')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Your question about the text')).toHaveFocus())
    expect(asked()).toEqual([])
    await user.keyboard('What is this?{Enter}')
    await screen.findByText('Done.')
    expect(bodies()).toMatchObject([{ action: 'ASK', message: 'What is this?', source: { ...selection, kind: 'SELECTION' } }])
    // It has become part of the question, with a link to its page.
    expect(screen.queryByRole('button', { name: 'Remove the text' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'A page' })).toHaveAttribute('href', selection.url)
  })

  it('lets the attached text be removed', async () => {
    const user = await renderPanel(server)
    await intent({ kind: 'selection', action: 'ASK', selection })
    await user.click(await screen.findByRole('button', { name: 'Remove the text' }))
    expect(screen.queryByText(selection.text)).not.toBeInTheDocument()
  })

  it('sends Explain at once, in a new conversation', async () => {
    const user = await renderPanel(server)
    await user.type(await field(), 'Before{Enter}')
    await screen.findByText('Done.')
    await intent({ kind: 'selection', action: 'EXPLAIN', selection })
    await waitFor(() => expect(bodies()).toHaveLength(2))
    expect(bodies()[1]).toMatchObject({ action: 'EXPLAIN', message: '', source: { text: selection.text }, conversation_id: null })
    expect(screen.getAllByText('Explain this text.')[0]).toBeInTheDocument()
    expect(screen.queryByText('Before')).not.toBeInTheDocument()
  })

  it('shows a selection that is too long before sending its first part', async () => {
    const user = await renderPanel(server)
    await waitFor(() => expect(server.sent('/assistant/config')).toHaveLength(1))
    await intent({ kind: 'selection', action: 'SUMMARIZE', selection: { ...selection, text: 'x'.repeat(2_000) } })
    expect(await screen.findByText(/Only the first 1,500 of 2,000 characters will be sent/)).toBeInTheDocument()
    expect(asked()).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Summarize' }))
    await screen.findByText('Done.')
    expect(bodies()[0]!.source!.text).toHaveLength(1_500)
  })

  it('takes the selection with a button, and pasted text as the text to work on', async () => {
    const user = await renderPanel(server)
    await user.click(await screen.findByRole('tab', { name: 'Text' }))
    chromeMock().scripting.executeScript.mockResolvedValueOnce([{ result: { ...selection, text: '' } }])
    await user.click(await screen.findByRole('button', { name: 'Selection' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No text is selected')
    await user.click(await field())
    await user.paste('Pasted words')
    expect(screen.getByText(/^Pasted text, 12 characters/)).toBeInTheDocument()
    expect(await field()).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(await screen.findByRole('menuitem', { name: /^Translate into/ }))
    await screen.findByText('Done.')
    expect(bodies()[0]).toMatchObject({ action: 'TRANSLATE', source: { kind: 'PASTED', text: 'Pasted words' } })
    expect(screen.getAllByText('Translate this text into English.')[0]).toBeInTheDocument()
  })

  it('reads the page only when asked, and shows all of it before it is sent', async () => {
    const user = await renderPanel(server)
    await user.click(await screen.findByRole('tab', { name: 'Text' }))
    expect(chromeMock().scripting.executeScript).not.toHaveBeenCalled()
    const result = { text: '# Title\n\nThe end of the page', title: 'A page', url: selection.url, total: 9_000 }
    chromeMock().scripting.executeScript.mockResolvedValueOnce([{ result }])
    await user.click(await screen.findByRole('button', { name: 'This page' }))
    await user.click(await screen.findByRole('button', { name: 'Show all' }))
    expect(screen.getByRole('region', { name: 'Everything that will be sent' })).toHaveTextContent(/https:\/\/example.com.*The end of the page/)
    expect(screen.getByText(/Only the first 28 of 9,000 characters/)).toBeInTheDocument()
    expect(bodies()).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Explain' }))
    await screen.findByText('Done.')
    expect(bodies()).toMatchObject([{ action: 'EXPLAIN_PAGE', source: { kind: 'PAGE', text: result.text } }])
  })

  it('works on typed text too, with every action', async () => {
    const user = await renderPanel(server)
    await user.click(await screen.findByRole('tab', { name: 'Text' }))
    expect(await screen.findByRole('button', { name: 'More actions' })).toBeDisabled()
    await user.type(await field(), 'Hello team, i has a question')
    expect(screen.getByRole('button', { name: 'Improve' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getAllByRole('menuitem')).toHaveLength(12)
    await user.click(screen.getByRole('menuitem', { name: 'Fix grammar' }))
    await screen.findByText('Done.')
    expect(bodies()).toMatchObject([{ action: 'FIX_GRAMMAR', message: '', source: { text: 'Hello team, i has a question' } }])
    expect(await field()).toHaveValue('')
  })

  it('says when the server used only part of the text', async () => {
    const [start, delta, done] = answerEvents('Short.') as [string, string, string]
    server.on(ASK, events(start, delta, done.replace('"source_shortened":false', '"source_shortened":true')))
    await renderPanel(server)
    await field()
    await intent({ kind: 'selection', action: 'SUMMARIZE', selection })
    expect(await screen.findByText(/only its first part was used/)).toBeInTheDocument()
  })

  it('shows why something did not work', async () => {
    const user = await renderPanel(server)
    await intent({ kind: 'problem', message: 'Chrome does not allow it here.' })
    expect(await screen.findByRole('alert')).toHaveTextContent('Chrome does not allow it here.')
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('ends a capture that the server cannot use', async () => {
    await renderPanel(server)
    await intent({ kind: 'capturing', capture: 7 })
    expect(await screen.findByText(/Image questions are not set up/)).toBeInTheDocument()
    await waitFor(() => expect(chromeMock().runtime.sendMessage).toHaveBeenCalledWith({ type: 'cancel-capture', tabId: 7 }))
  })
})

describe('around the conversation', () => {
  beforeEach(async () => {
    server = await signedInServer()
  })

  it('changes mode with the arrow keys and keeps the draft', async () => {
    const user = await renderPanel(server)
    await user.type(await field(), 'Draft')
    await user.click(screen.getByRole('tab', { name: 'Ask' }))
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Text' })).toHaveFocus()
    expect(await field()).toHaveValue('Draft')
    await user.keyboard('{End}')
    expect(screen.getByRole('tab', { selected: true })).toHaveAccessibleName('Code')
    expect(await screen.findByText(/Code questions are not set up/)).toBeInTheDocument()
  })

  it.each([
    ['LIVE', 'Buy Pro'],
    ['OFF', 'Order Pro'],
  ])('shows what the plan allows, and the way to more: online payment %s, "%s"', async (online_payment, name) => {
    const website = { website_url: 'https://party.example' }
    const allowances = [
      { kind: 'TEXT', used: 20, limit: 20, extra: 0, runs_out_at: null },
      { kind: 'AUDIO', used: 61, limit: 600, extra: 0, runs_out_at: null },
    ]
    server
      .on('GET /account/allowance', json({ product: 'EXTENSION', source: 'FREE', plan_name: 'Free', allowances, renews_at: '2027-01-11T00:00:00Z', ends_at: null }))
      .on('GET /assistant/usage', problem(503, 'unavailable', 'Later.'))
      .on('GET /public/site', json({ ...website, online_payment, products: [{ product: 'EXTENSION', free_for_all: false, plans: [PRO], downloads: [], store_url: '' }] }))
      .on(ASK, problem(402, 'allowance_used', 'You have used all 20 answers to text of your plan.'))
    const user = await renderPanel(server, { config: config(website) })
    await user.type(await field(), 'One more?{Enter}')
    expect(await screen.findByText('You have used all 20 answers to text of your plan.')).toBeInTheDocument()
    expect(await screen.findByRole('link', { name })).toHaveAttribute('href', `https://party.example/pricing?plan=${PRO.id}`)
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('menuitem', { name: 'Usage' }))
    const plan = within(await screen.findByRole('region', { name: 'Your plan' }))
    expect(plan.getByText('Used up')).toBeInTheDocument()
    expect(plan.getByRole('meter', { name: 'Browser extension, listening' })).toHaveAttribute('aria-valuetext', '2 of 10 minutes used')
    expect(plan.getByRole('link', { name: 'See plans' })).toBeInTheDocument()
  })

  it('says that AI is switched off', async () => {
    await renderPanel(server, { config: config({ ai_enabled: false, ready: [] }) })
    expect(await screen.findByText('AI is switched off')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('closes the menu first with Escape, and the panel only when nothing is waiting', async () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    const user = await renderPanel(server)
    await field()
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Conversations', 'Meeting', 'Models', 'Usage', 'Settings', 'Sign out'])
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    await user.type(await field(), 'Draft{Escape}')
    expect(close).not.toHaveBeenCalled()
    await user.clear(await field())
    await user.keyboard('{Escape}')
    expect(close).toHaveBeenCalledOnce()
  })

  it('keeps an unsent question when the session ends, but not for another person', async () => {
    const user = await renderPanel(server)
    await user.type(await field(), 'My question')
    server.on('POST /auth/refresh', problem(401, 'session_expired')).on('GET /conversations', problem(401, 'token_expired'))
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('menuitem', { name: 'Conversations' }))
    expect(await screen.findByText(/Your session ended/)).toBeInTheDocument()
    const other = { ...USER, id: '5b1b1b1b-0000-4000-8000-000000000002' }
    await act(() => chrome.storage.session.set({ auth: { accessToken: 'other', user: other } }))
    expect(await field()).toHaveValue('')
  })
})
