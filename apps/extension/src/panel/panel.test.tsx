import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { chromeMock } from '@/test/chrome'
import { ASK, config, intent, renderPanel } from '@/test/render-panel'
import { answerEvents, event, events, problem, Server, signedInServer, tokens, USER } from '@/test/server'
import { chat } from './chat'

const selection = { text: 'Text from the page', title: 'A page', url: 'https://example.com' }
const field = () => screen.findByRole('textbox')
let server: Server
const asked = () => server.sent('/answer/text/stream').map((request) => (request.body as { message: string }).message)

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
    expect(server.requests).toHaveLength(0)
    await user.type(screen.getByLabelText('Email'), USER.email)
    await user.type(screen.getByLabelText('Password'), 'a password{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('not correct')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await field()).toHaveFocus()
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
    expect(asked()).toEqual([`What is this?\n\nSelected text:\n${selection.text}`])
    expect(screen.queryByText('From A page')).not.toBeInTheDocument()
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
    await waitFor(() => expect(asked()).toHaveLength(2))
    expect(asked()[1]).toBe(`Explain this text.\n\nSelected text:\n${selection.text}`)
    expect((server.sent('/answer/text/stream')[1]!.body as { conversation_id: unknown }).conversation_id).toBeNull()
    expect(screen.queryByText('Before')).not.toBeInTheDocument()
  })

  it('does not send a selection that is too long', async () => {
    await renderPanel(server)
    await waitFor(() => expect(server.sent('/assistant/config')).toHaveLength(1))
    await intent({ kind: 'selection', action: 'SUMMARIZE', selection: { ...selection, text: 'x'.repeat(2_000) } })
    expect(await screen.findByText(/characters too long/)).toBeInTheDocument()
    expect(asked()).toEqual([])
  })

  it('takes the selection with a button, and pasted text as the text to work on', async () => {
    const user = await renderPanel(server)
    await user.click(await screen.findByRole('tab', { name: 'Text' }))
    chromeMock().scripting.executeScript.mockResolvedValueOnce([{ result: { ...selection, text: '' } }])
    await user.click(await screen.findByRole('button', { name: 'Use the selected text' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No text is selected')
    await user.click(await field())
    await user.paste('Pasted words')
    expect(screen.getByText('Pasted text')).toBeInTheDocument()
    expect(await field()).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Translate' }))
    await screen.findByText('Done.')
    expect(asked()[0]).toContain('Pasted words')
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
    await intent({ kind: 'capturing', tabId: 7 })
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
    expect(screen.getByRole('menuitem', { name: 'Meetings' })).toHaveAttribute('aria-disabled', 'true')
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
