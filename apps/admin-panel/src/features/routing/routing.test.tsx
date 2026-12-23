import { screen, waitFor } from '@testing-library/react'
import { fail, model, route, routeTarget, settings } from '@/test/mock-api'
import { chooseOption, openApp } from '@/test/render-app'

const backup = model({ id: 'model-2', display_name: 'Backup', model_identifier: 'backup' })
const coding = route({ task_type: 'CODING', is_available: false, is_enabled: false, targets: [] })
const base = { 'GET /routing': [route(), coding], 'GET /models': [model(), backup], 'GET /settings': settings() }

test('shows an error with a retry', async () => {
  const { server, user } = openApp('/routing', { ...base, 'GET /routing': () => fail(500, 'internal_error', 'It broke.') })
  expect(await screen.findByText('The routes could not be loaded')).toBeInTheDocument()
  server.on('GET /routing', [route()])
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Answers first')).toBeInTheDocument()
})

test('adds a fallback, changes the order and saves', async () => {
  const { server, user } = openApp('/routing', { ...base, 'PUT /routing/GENERAL_TEXT': route() })
  expect(await screen.findByText(/There is no fallback/)).toBeInTheDocument()
  expect(screen.getByText('Not available yet')).toBeInTheDocument()
  const save = screen.getByRole('button', { name: 'Save route' })
  expect(save).toBeDisabled()

  await chooseOption(user, screen.getByRole('combobox', { name: 'Add a fallback model' }), 'Backup')
  await user.click(screen.getByRole('button', { name: 'Move Backup up' }))
  await user.type(screen.getByLabelText(/Wait at most/), '500')
  expect(screen.getByText('Enter a whole number from 1 to 300.')).toBeInTheDocument()
  await user.click(save)
  expect(server.calls('PUT /routing/GENERAL_TEXT')).toHaveLength(0)

  await user.clear(screen.getByLabelText(/Wait at most/))
  await user.type(screen.getByLabelText(/Wait at most/), '30')
  server.on('GET /routing', [route({ updated_at: '2026-12-20T07:00:00Z', timeout_seconds: 30 }), coding])
  await user.click(save)
  await waitFor(() =>
    expect(server.calls('PUT /routing/GENERAL_TEXT')[0]?.body).toEqual({
      is_enabled: true,
      model_ids: ['model-2', 'model-1'],
      timeout_seconds: 30,
      max_retries: null,
      required_capabilities: [],
    }),
  )
  expect(await screen.findByText('Route saved. It applies to the next request.')).toBeInTheDocument()
})

test('does not save an active route without a model', async () => {
  const { server, user } = openApp('/routing', base)
  await user.click(await screen.findByRole('button', { name: 'Remove Gemini Flash' }))
  await user.click(screen.getByRole('button', { name: 'Save route' }))
  expect(screen.getByText('Choose a model, or turn the route off.')).toBeInTheDocument()
  expect(server.calls('PUT /routing/GENERAL_TEXT')).toHaveLength(0)
})

test('puts a refusal beside the model it is about', async () => {
  const { user } = openApp('/routing', {
    ...base,
    'PUT /routing/GENERAL_TEXT': () =>
      fail(422, 'invalid_input', 'Some models cannot serve this route.', {
        details: [{ field: 'model_ids.1', message: 'Backup: Its provider is turned off.' }],
      }),
  })
  await chooseOption(user, await screen.findByRole('combobox', { name: 'Add a fallback model' }), 'Backup')
  await user.click(screen.getByRole('button', { name: 'Save route' }))
  expect(await screen.findByText('Its provider is turned off. Requests skip it.')).toBeInTheDocument()
  expect(screen.getByText('Some models cannot serve this route.')).toBeInTheDocument()
})

test('warns about a model that requests skip now', async () => {
  openApp('/routing', { ...base, 'GET /routing': [route({ targets: [routeTarget({ problem: 'It is turned off.' })] })] })
  expect(await screen.findByText('It is turned off. Requests skip it.')).toBeInTheDocument()
})

test('offers only models that read images for questions about pictures', async () => {
  const sees = model({ id: 'model-3', display_name: 'Seeing model', supports_image_input: true })
  const { user } = openApp('/routing', {
    ...base,
    'GET /routing': [route({ task_type: 'IMAGE', targets: [] })],
    'GET /models': [model(), sees],
  })
  expect(await screen.findByText('Answer questions about pictures')).toBeInTheDocument()
  await user.click(screen.getAllByRole('combobox')[0]!)
  expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([expect.stringContaining('Seeing model')])
})
