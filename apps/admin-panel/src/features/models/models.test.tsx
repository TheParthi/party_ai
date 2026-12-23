import { screen, waitFor, within } from '@testing-library/react'
import { fail, model, provider } from '@/test/mock-api'
import { chooseOption, openApp } from '@/test/render-app'

const base = { 'GET /models': [model()], 'GET /providers': [provider()] }

test('sends a new installation to the providers first', async () => {
  openApp('/models', { 'GET /models': [], 'GET /providers': [] })
  expect(await screen.findByText('Add a provider first')).toBeInTheDocument()
})

test('shows prices, says when they are missing, and only confirmed models can be turned on', async () => {
  openApp('/models', {
    ...base,
    'GET /models': [
      model(),
      model({
        id: 'm2',
        display_name: 'Mystery',
        is_enabled: false,
        availability: 'UNVALIDATED',
        input_price_per_million: null,
        output_price_per_million: null,
        price_currency: null,
      }),
    ],
  })
  expect(await screen.findByText('₹8.50 in, ₹34.00 out')).toBeInTheDocument()
  const mystery = within(screen.getByRole('row', { name: /Mystery/ }))
  expect(mystery.getByText('Not set')).toBeInTheDocument()
  expect(mystery.getByRole('switch')).toBeDisabled()
  expect(screen.getByRole('switch', { name: 'Use Gemini Flash' })).toBeChecked()
})

test('turns a model off, and says why when that fails', async () => {
  const { server, user } = openApp('/models', { ...base, 'PATCH /models/model-1': () => fail(409, 'conflict', 'Not now.') })
  const use = await screen.findByRole('switch', { name: 'Use Gemini Flash' })
  await user.click(use)
  expect(await screen.findByText('Not now.')).toBeInTheDocument()
  server.on('PATCH /models/model-1', model({ is_enabled: false }))
  server.on('GET /models', [model({ is_enabled: false })])
  await user.click(use)
  await waitFor(() => expect(use).not.toBeChecked())
  expect(server.calls('PATCH /models/model-1').at(-1)?.body).toEqual({ is_enabled: false })
})

test('adds a model from the provider’s own list, with the limits it reports', async () => {
  const { server, user } = openApp('/models', {
    ...base,
    'GET /providers/provider-1/available-models': [
      { identifier: 'gemini-pro', display_name: 'Gemini Pro', context_window: 200000, max_output_tokens: 9000, already_added: false },
      { identifier: 'gemini-flash', display_name: 'Gemini Flash', context_window: null, max_output_tokens: null, already_added: true },
    ],
    'POST /models': model({ id: 'm2', display_name: 'Gemini Pro', is_enabled: false }),
  })
  await user.click(await screen.findByRole('button', { name: 'Add model' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Add model' }))
  await chooseOption(user, dialog.getByRole('combobox', { name: 'Provider' }), 'Google Gemini')
  await user.click(await dialog.findByRole('combobox', { name: 'Model' }))
  expect(screen.queryByRole('option', { name: /gemini-flash/ })).not.toBeInTheDocument()
  await user.click(await screen.findByRole('option', { name: /gemini-pro/ }))
  expect(dialog.getByLabelText('Name')).toHaveValue('Gemini Pro')
  expect(dialog.getByLabelText(/Reads at most/)).toHaveValue('200000')

  await user.type(dialog.getByLabelText('Input'), '0.10')
  expect(dialog.getByLabelText('Source (optional)')).toBeInTheDocument()
  await user.click(dialog.getByRole('checkbox', { name: 'I checked these prices at the source' }))
  expect(dialog.getByLabelText('Source')).toBeInTheDocument()
  await user.click(dialog.getByRole('button', { name: 'Add model' }))
  expect(await dialog.findByText('Enter this price too.')).toBeInTheDocument()
  expect(dialog.getByText('Say where the prices come from.')).toBeInTheDocument()
  await user.type(dialog.getByLabelText('Output'), '0.40')
  await user.type(dialog.getByLabelText(/Source/), 'Price page')
  await user.click(dialog.getByRole('button', { name: 'Add model' }))
  expect(await screen.findByText('Added Gemini Pro')).toBeInTheDocument()
  expect(server.calls('POST /models')[0]?.body).toMatchObject({
    provider_id: 'provider-1',
    model_identifier: 'gemini-pro',
    input_price_per_million: '0.10',
    output_price_per_million: '0.40',
    price_currency: 'USD',
    price_verified: true,
    context_window: 200000,
  })
})

test('the name can be typed when the provider’s list cannot be read', async () => {
  const { user } = openApp('/models', {
    ...base,
    'GET /providers/provider-1/available-models': () => fail(502, 'provider_error', 'The provider is down.'),
    'POST /models': () => fail(409, 'model_exists', 'This provider already has a model with this identifier.'),
  })
  await user.click(await screen.findByRole('button', { name: 'Add model' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Add model' }))
  await chooseOption(user, dialog.getByRole('combobox', { name: 'Provider' }), 'Google Gemini')
  expect(await dialog.findByText(/The provider is down/)).toBeInTheDocument()
  await user.type(dialog.getByLabelText('Model'), 'gemini-flash')
  await user.type(dialog.getByLabelText('Name'), 'Flash')
  await user.click(dialog.getByRole('button', { name: 'Add model' }))
  expect(await dialog.findByText('This provider already has a model with this identifier.')).toBeInTheDocument()
})

test('edits prices and checks the model with the provider', async () => {
  const { server, user } = openApp('/models', {
    ...base,
    'PATCH /models/model-1': model(),
    'POST /models/model-1/validate': model({ last_validation_error: 'UNSUPPORTED_MODEL', availability: 'UNAVAILABLE' }),
  })
  await user.click(await screen.findByRole('button', { name: 'Details of Gemini Flash' }))
  await user.click(screen.getByRole('button', { name: 'Check Gemini Flash with the provider' }))
  expect(await screen.findByText('Gemini Flash could not be confirmed')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Edit Gemini Flash' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Edit Gemini Flash' }))
  const input = dialog.getByLabelText('Input')
  expect(input).toHaveValue('8.5')
  await user.clear(input)
  await user.type(input, '9')
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() =>
    expect(server.calls('PATCH /models/model-1').at(-1)?.body).toMatchObject({ input_price_per_million: '9', price_currency: 'INR' }),
  )
})
