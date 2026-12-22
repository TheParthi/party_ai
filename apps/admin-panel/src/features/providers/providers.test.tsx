import { screen, waitFor, within } from '@testing-library/react'
import { connectionTest, fail, provider, providerTypes } from '@/test/mock-api'
import { chooseOption, openApp } from '@/test/render-app'

const KEY = 'sk-test-new-key-1234'
const keyless = provider({ credential: null, is_enabled: false, connection_status: 'UNTESTED', configuration_status: 'UNCONFIGURED' })

test('shows loading, an error with retry, and an empty system', async () => {
  const { server, user } = openApp('/providers', { 'GET /providers': () => fail(500, 'internal_error', 'It broke.') })
  expect(await screen.findByText('AI providers could not be loaded')).toBeInTheDocument()
  server.on('GET /providers', [])
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('No provider yet')).toBeInTheDocument()
})

test('lists providers with their state', async () => {
  openApp('/providers', {
    'GET /providers': [
      provider(),
      { ...keyless, id: 'p2', name: 'Spare' },
      provider({ id: 'p3', name: 'Broken', connection_status: 'FAILING', last_failure_category: 'QUOTA_EXHAUSTED' }),
    ],
  })
  expect(within(await screen.findByRole('row', { name: /^Google Gemini On/ })).getByText('On')).toBeInTheDocument()
  expect(within(screen.getByRole('row', { name: /Spare/ })).getByText('Needs a key')).toBeInTheDocument()
  expect(within(screen.getByRole('row', { name: /Broken/ })).getByText('Out of quota')).toBeInTheDocument()
})

test('adds a provider; an address is asked for only when the type needs one', async () => {
  const { server, router, user } = openApp('/providers', {
    'GET /providers': [],
    'GET /provider-types': providerTypes,
    'POST /providers': () => fail(409, 'name_in_use', 'A provider with this name already exists.'),
    'GET /providers/provider-1': keyless,
  })
  await user.click(await screen.findByRole('button', { name: 'Add provider' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Add provider' }))
  expect(await dialog.findByLabelText('Name')).toHaveValue('Google Gemini')
  expect(dialog.queryByLabelText('Address')).not.toBeInTheDocument()

  await chooseOption(user, dialog.getByRole('combobox', { name: 'Type' }), 'OpenAI-compatible')
  expect(dialog.getByLabelText('Name')).toHaveValue('OpenAI-compatible server')
  await user.click(dialog.getByRole('button', { name: 'Add provider' }))
  expect(await dialog.findByText('Enter the address of the server.')).toBeInTheDocument()
  await user.type(dialog.getByLabelText('Address'), 'https://llm.example.com/v1')
  await user.click(dialog.getByRole('button', { name: 'Add provider' }))
  expect(await dialog.findByText('A provider with this name already exists.')).toBeInTheDocument()

  server.on('POST /providers', keyless)
  await user.click(dialog.getByRole('button', { name: 'Add provider' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/providers/provider-1'))
  expect(server.calls('POST /providers').at(-1)?.body).toEqual({
    provider_type: 'openai_compatible',
    name: 'OpenAI-compatible server',
    base_url: 'https://llm.example.com/v1',
  })
})

test('saves and tests the first key, and keeps no copy of it', async () => {
  const { server, user } = openApp('/providers/provider-1', {
    'GET /providers/provider-1': keyless,
    'GET /provider-types': providerTypes,
    'POST /providers/provider-1/credentials': provider(),
    'POST /providers/provider-1/test': connectionTest(),
  })
  await user.click(await screen.findByRole('button', { name: 'Add API key' }))
  const dialog = within(await screen.findByRole('dialog'))
  const input = dialog.getByLabelText('API key')
  expect(input).toHaveAttribute('type', 'password')
  await user.type(input, 'short')
  await user.click(dialog.getByRole('button', { name: 'Save and test' }))
  expect(await dialog.findByText('An API key has at least 8 characters.')).toBeInTheDocument()

  await user.clear(input)
  await user.type(input, KEY)
  server.on('GET /providers/provider-1', provider({ is_enabled: false }))
  await user.click(dialog.getByRole('button', { name: 'Save and test' }))
  expect(await screen.findByText('Key saved. The connection works.')).toBeInTheDocument()
  expect(server.calls('POST /providers/provider-1/credentials')[0]?.body).toEqual({ api_key: KEY })
  expect(server.calls('POST /providers/provider-1/test')).toHaveLength(1)

  expect(await screen.findByText('••••9999')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(document.body.innerHTML).not.toContain(KEY)
  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(KEY)
})

test('a new key that does not work leaves the current one in use', async () => {
  const { user } = openApp('/keys', {
    'GET /providers': [provider()],
    'GET /provider-types': providerTypes,
    'POST /providers/provider-1/credentials/rotate': {
      test: connectionTest({ ok: false, error_category: 'INVALID_CREDENTIAL', message: 'Refused.' }),
      provider: provider(),
    },
  })
  await user.click(await screen.findByRole('button', { name: 'Manage the key of Google Gemini' }))
  await user.click(await screen.findByRole('menuitem', { name: 'Replace key' }))
  const dialog = within(await screen.findByRole('dialog'))
  await user.type(dialog.getByLabelText('API key'), KEY)
  await user.click(dialog.getByRole('button', { name: 'Test and switch' }))
  expect(await dialog.findByText('Key refused. The current key stays in use.')).toBeInTheDocument()
})

test('replacing at once uses the replace endpoint', async () => {
  const { server, user } = openApp('/keys', {
    'GET /providers': [provider()],
    'GET /provider-types': providerTypes,
    'PATCH /providers/provider-1/credentials': provider(),
    'POST /providers/provider-1/test': connectionTest({ ok: false, error_category: 'NETWORK', message: 'Not reachable.' }),
  })
  await user.click(await screen.findByRole('button', { name: 'Manage the key of Google Gemini' }))
  await user.click(await screen.findByRole('menuitem', { name: 'Replace key' }))
  const dialog = within(await screen.findByRole('dialog'))
  await user.type(dialog.getByLabelText('API key'), KEY)
  await user.click(dialog.getByRole('radio', { name: /Replace at once/ }))
  await user.click(dialog.getByRole('button', { name: 'Replace key' }))
  expect(await screen.findByText('Key saved, but the test failed')).toBeInTheDocument()
  expect(server.calls('PATCH /providers/provider-1/credentials')).toHaveLength(1)
})

test('revokes only after confirmation', async () => {
  const { server, user } = openApp('/providers/provider-1', {
    'GET /providers/provider-1': provider(),
    'DELETE /providers/provider-1/credentials': keyless,
  })
  await user.click(await screen.findByRole('button', { name: 'Revoke key' }))
  const dialog = within(await screen.findByRole('alertdialog', { name: 'Revoke the API key of Google Gemini?' }))
  expect(server.calls('DELETE /providers/provider-1/credentials')).toHaveLength(0)
  server.on('GET /providers/provider-1', keyless)
  await user.click(dialog.getByRole('button', { name: 'Revoke key' }))
  expect(await screen.findByText('Next step: add an API key.')).toBeInTheDocument()
})

test('tests the connection, then offers to turn the provider on', async () => {
  const off = provider({ is_enabled: false, connection_status: 'UNTESTED' })
  const { server, user } = openApp('/providers/provider-1', {
    'GET /providers/provider-1': off,
    'POST /providers/provider-1/test': connectionTest({
      ok: false,
      error_category: 'INVALID_CREDENTIAL',
      message: 'The provider refused this key.',
    }),
    'POST /providers/provider-1/enable': provider(),
  })
  await user.click(await screen.findByRole('button', { name: 'Test connection' }))
  expect(await screen.findByText('The provider refused this key.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Turn on' })).not.toBeInTheDocument()

  server.on('POST /providers/provider-1/test', connectionTest())
  server.on('GET /providers/provider-1', { ...off, connection_status: 'HEALTHY' })
  await user.click(screen.getByRole('button', { name: 'Test connection' }))
  server.on('GET /providers/provider-1', provider())
  await user.click(await screen.findByRole('button', { name: 'Turn on' }))
  expect(await screen.findByText('Turned on Google Gemini')).toBeInTheDocument()
  expect(await screen.findByRole('button', { name: 'Turn off' })).toBeInTheDocument()
})
