import { screen, waitFor, within } from '@testing-library/react'
import { chromeMock, TAB } from '~/test/chrome'
import { intent, page, renderPanel } from '~/test/render-panel'
import { json, problem, signedInServer, USER, type Server } from '~/test/server'
import { chat } from '@/panel/chat'
import { targetLanguage } from '@/panel/compose'

const item = (id: string, title: string) => ({ id, title, created_at: '2026-12-20T08:00:00Z', updated_at: '2026-12-20T08:00:00Z' })
let server: Server
beforeEach(async () => {
  server = await signedInServer()
})

describe('conversations', () => {
  async function openList() {
    const user = await renderPanel(server)
    await user.click(await screen.findByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('menuitem', { name: 'Conversations' }))
    expect(await screen.findByRole('heading', { name: 'Conversations' })).toHaveFocus()
    return user
  }

  it('shows more, and opens one', async () => {
    server
      .on('GET /conversations', page([item('a', 'First')], 31), page([item('b', 'Second')], 31, 30))
      .on('GET /conversations/b', json({ ...item('b', 'Second'), total_messages: 1, messages: [{ id: 'm', sequence: 1, author: 'USER', content: 'Old question', status: 'COMPLETE', model_name: null }] }))
    const user = await openList()
    await user.click(await screen.findByRole('button', { name: 'Show more' }))
    await user.click(await screen.findByRole('button', { name: /^Second/ }))
    expect(await screen.findByText('Old question')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Second')
    expect(await screen.findByRole('textbox')).toHaveFocus()
  })

  it('searches on the server', async () => {
    server.on('GET /conversations', (request) => page(new URL(request.url).searchParams.get('search') ? [] : [item('a', 'First')]))
    const user = await openList()
    await user.type(await screen.findByRole('searchbox'), 'nothing{Enter}')
    expect(await screen.findByText('Nothing found for “nothing”')).toBeInTheDocument()
  })

  it('renames, and deletes only after a confirmation', async () => {
    server
      .on('GET /conversations', page([item('a', 'First')]))
      .on('PATCH /conversations/a', json(item('a', 'New name')))
      .on('DELETE /conversations/a', problem(500, 'internal', 'It failed.'), new Response(null, { status: 204 }))
    const user = await openList()
    const choose = async (name: string) => {
      await user.click(await screen.findByRole('button', { name: /^Rename or delete/ }))
      await user.click(screen.getByRole('menuitem', { name }))
    }
    await choose('Rename')
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'New name{Enter}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(server.requests.find(({ method }) => method === 'PATCH')?.body).toEqual({ title: 'New name' })
    await choose('Delete')
    const dialog = screen.getByRole('alertdialog')
    expect(server.requests.some(({ method }) => method === 'DELETE')).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('It failed.')
    server.on('GET /conversations', page([]))
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('No conversations yet')).toBeInTheDocument()
  })

  it('offers to load again after a failure', async () => {
    server.on('GET /conversations', problem(400, 'bad', 'Not now.'), page([item('a', 'First')]))
    const user = await openList()
    expect(await screen.findByText('Your conversations could not be loaded')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('First')).toBeInTheDocument()
  })
})

describe('settings', () => {
  async function openSettings() {
    const user = await renderPanel(server)
    await intent({ kind: 'settings' })
    await screen.findByRole('heading', { name: 'Settings' })
    return user
  }

  it('asks Chrome for one site or all sites, straight from the click', async () => {
    const { permissions } = chromeMock()
    const user = await openSettings()
    const part = within(screen.getByRole('region', { name: 'Answers beside selected text' }))
    expect(await part.findByText('Off')).toBeInTheDocument()
    await user.click(part.getByRole('button', { name: 'Turn on for example.com' }))
    expect(permissions.request).toHaveBeenLastCalledWith({ origins: ['https://example.com/*'] })
    permissions.getAll.mockResolvedValue({ origins: ['http://localhost:8200/*', 'https://example.com/*'] })
    permissions.onAdded.dispatch({})
    await user.click(await part.findByRole('button', { name: 'Turn off on example.com' }))
    expect(permissions.remove).toHaveBeenLastCalledWith({ origins: ['https://example.com/*'] })
    await user.click(part.getByRole('button', { name: 'Turn on for all sites' }))
    expect(permissions.request).toHaveBeenLastCalledWith({ origins: ['<all_urls>'] })
  })

  it('hides the button on one site when all are allowed', async () => {
    const { permissions } = chromeMock()
    permissions.getAll.mockResolvedValue({ origins: ['http://localhost:8200/*', '<all_urls>'] })
    const user = await openSettings()
    await user.click(await screen.findByRole('button', { name: 'Hide on example.com' }))
    expect(await chrome.storage.local.get('hiddenSites')).toEqual({ hiddenSites: ['https://example.com/*'] })
    await user.click(await screen.findByRole('button', { name: 'Show it again on example.com' }))
    expect(await chrome.storage.local.get('hiddenSites')).toEqual({ hiddenSites: [] })
    const bar = screen.getByRole('switch', { name: /^Show a bar when I select text/ })
    expect(bar).not.toBeChecked()
    await user.click(bar)
    await waitFor(() => expect(bar).toBeChecked())
    expect(await chrome.storage.local.get('showBar')).toEqual({ showBar: true })
    await user.click(screen.getByRole('button', { name: 'Turn off' }))
    expect(permissions.remove).toHaveBeenCalledWith({ origins: ['<all_urls>'] })
  })

  it('explains how to choose a site that Chrome does not name', async () => {
    chromeMock().tabs.get.mockResolvedValue({ ...TAB, url: undefined })
    await openSettings()
    expect(await screen.findByText(/For one site only/)).toBeInTheDocument()
  })

  it('saves the theme with the account, and goes back when that fails', async () => {
    server.on('PATCH /auth/me', problem(500, 'internal'), json({ ...USER, theme: 'DARK' }))
    const user = await openSettings()
    await user.click(screen.getByRole('radio', { name: 'Dark' }))
    expect(await screen.findByText('The theme could not be saved. Try again.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Same as device' })).toBeChecked())
    await user.click(screen.getByRole('radio', { name: 'Dark' }))
    await waitFor(() => expect(server.requests.filter(({ method }) => method === 'PATCH')).toHaveLength(2))
    expect(server.requests.at(-1)?.body).toEqual({ theme: 'DARK' })
    expect(document.documentElement).toHaveClass('dark')
  })

  it('saves how answers should be, and uses it for the next translation', async () => {
    const saved = { ...USER, preferences: { ...USER.preferences, target_language: 'Tamil' } }
    server.on('PATCH /auth/me', json(saved), problem(500, 'internal'))
    const user = await openSettings()
    await user.click(screen.getByRole('combobox', { name: 'Translate into' }))
    await user.click(await screen.findByRole('option', { name: 'Tamil' }))
    expect(server.sent('/auth/me').at(-1)!.body).toEqual({ preferences: { target_language: 'Tamil' } })
    await waitFor(() => expect(targetLanguage()).toBe('Tamil'))
    await user.click(screen.getByRole('radio', { name: /^Concise/ }))
    expect(await screen.findByText('This could not be saved. Try again.')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /^Balanced/ })).toBeChecked()
  })

  it('lets the user choose the keys, and refuses those that are taken', async () => {
    const user = await openSettings()
    const saved = async () => (await chrome.storage.local.get('keys')).keys
    await user.click(await screen.findByRole('button', { name: /^Change the keys for: Answer the selected question\. Now Alt\+A/ }))
    await user.keyboard('{Alt>}e{/Alt}')
    expect(screen.getByRole('alert')).toHaveTextContent('has these keys already')
    expect(await saved()).toBeUndefined()
    await user.keyboard('{Control>}{Shift>}k{/Shift}{/Control}')
    await waitFor(async () => expect(await saved()).toEqual({ 'answer-selection': 'Ctrl+Shift+K' }))
    // A key of the browser may be taken, and the row says what it no longer does.
    await user.click(await screen.findByRole('button', { name: /Answer the selected question\. Now Ctrl\+Shift\+K/ }))
    await user.keyboard('{Control>}t{/Control}')
    expect(screen.getByRole('alert')).toHaveTextContent('Chrome or Windows keeps these keys')
    await user.keyboard('{Control>}p{/Control}')
    expect(await screen.findByText(/^Otherwise these keys print\./)).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: /Explain the selected text\. Now Alt\+E/ }))
    await user.keyboard('{Backspace}')
    expect(await screen.findByRole('button', { name: /Explain the selected text\. Now none/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reset all keys' }))
    expect(await screen.findByRole('button', { name: /Answer the selected question\. Now Alt\+A/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reset all keys' })).toBeDisabled()
  })

  it('shows the keys Chrome uses, and where they are changed', async () => {
    const user = await openSettings()
    expect(await screen.findByText('Alt+Space')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: "Open Chrome's shortcut settings" }))
    expect(chromeMock().tabs.create).toHaveBeenCalledWith({ url: 'chrome://extensions/shortcuts' })
  })

  it('deletes all conversations after a confirmation', async () => {
    server.on('DELETE /conversations', new Response(null, { status: 204 }))
    const user = await openSettings()
    const startNew = vi.spyOn(chat, 'startNew')
    await user.click(screen.getByRole('button', { name: 'Delete all conversations' }))
    expect(server.sent('/conversations')).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Delete all' }))
    expect(await screen.findByText('All conversations deleted')).toBeInTheDocument()
    expect(startNew).toHaveBeenCalled()
  })

  it('signs out', async () => {
    server.on('POST /auth/logout', new Response(null, { status: 204 }))
    const user = await openSettings()
    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('heading', { name: 'Sign in to Party' })).toBeInTheDocument()
  })
})

describe('somebody without an account', () => {
  async function signedOut(site: Response) {
    server.on('GET /public/site', site).on('POST /auth/logout', new Response(null, { status: 204 }))
    const user = await renderPanel(server)
    await user.click(await screen.findByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('menuitem', { name: 'Settings' }))
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
  }

  it('is led to the website', async () => {
    await signedOut(json({ signup_enabled: true, website_url: 'https://party.example' }))
    const link = await screen.findByRole('link', { name: 'Make a free one on the website' })
    expect(link).toHaveAttribute('href', 'https://party.example/signup')
    expect(link).toHaveAttribute('target', '_blank')
  })

  it.each([
    ['when nobody can make one', json({ signup_enabled: false, website_url: 'https://party.example' })],
    ['when the address is not one of a website', json({ signup_enabled: true, website_url: 'javascript:alert(1)' })],
    ['when the server is from before there was a website', problem(404, 'not_found', 'Not found')],
  ])('hears about the administrator %s', async (_, site) => {
    await signedOut(site)
    expect(await screen.findByText('No account? Your administrator creates it.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /website/ })).not.toBeInTheDocument()
  })
})
