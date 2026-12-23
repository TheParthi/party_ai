import { screen, waitFor, within } from '@testing-library/react'
import { fail, settings, systemStatus } from '@/test/mock-api'
import { chooseOption, openApp } from '@/test/render-app'

const base = { 'GET /system/status': systemStatus(), 'GET /settings': settings() }

test('turns AI off only after confirmation, and on again', async () => {
  const { server, user } = openApp('/system', {
    ...base,
    'POST /system/ai/disable': { enabled: false },
    'POST /system/ai/enable': { enabled: true },
  })
  await user.click(await screen.findByRole('button', { name: 'Turn AI off' }))
  const dialog = within(await screen.findByRole('alertdialog', { name: 'Turn off all AI requests?' }))
  expect(server.calls('POST /system/ai/disable')).toHaveLength(0)
  server.on('GET /system/status', systemStatus({ ai_enabled: false }))
  await user.click(dialog.getByRole('button', { name: 'Turn AI off' }))
  expect(await screen.findByText('Every question is refused, and nothing is spent.')).toBeInTheDocument()
  server.on('GET /system/status', systemStatus())
  await user.click(screen.getByRole('button', { name: 'Turn AI on' }))
  expect(await screen.findByText('Users can ask questions.')).toBeInTheDocument()
})

test('checks limits before saving and sends only what changed', async () => {
  const { server, user } = openApp('/system', {
    ...base,
    'PATCH /settings': settings({ requests_per_minute: 5, max_request_cost: null }),
  })
  const minute = await screen.findByLabelText('Questions a minute')
  const save = screen.getByRole('button', { name: 'Save request limits' })
  expect(save).toBeDisabled()
  await user.clear(minute)
  await user.type(minute, '0')
  await user.click(save)
  expect(await screen.findByText('Enter a whole number from 1 to 600.')).toBeInTheDocument()
  await user.clear(minute)
  await user.type(minute, '5')
  await user.clear(screen.getByLabelText('Most that one question may cost'))
  await user.click(save)
  await waitFor(() =>
    expect(server.calls('PATCH /settings')[0]?.body).toEqual({ requests_per_minute: 5, max_request_cost: null }),
  )
  await waitFor(() => expect(save).toBeDisabled())
})

test('saves cost settings and shows a refusal from the server', async () => {
  const { server, user } = openApp('/system', {
    ...base,
    'PATCH /settings': () => fail(422, 'validation_failed', 'Some values are not valid.', {
      details: [{ field: 'usd_to_inr_rate', message: 'Too high' }],
    }),
  })
  await user.type(await screen.findByLabelText('Rupees for one US dollar'), '90.5')
  await chooseOption(user, screen.getByRole('combobox', { name: 'Models without a known price' }), 'Do not use them')
  await user.click(screen.getByRole('button', { name: 'Save cost estimates' }))
  expect(await screen.findByText('Too high.')).toBeInTheDocument()
  expect(server.calls('PATCH /settings')[0]?.body).toEqual({ usd_to_inr_rate: '90.5', unpriced_policy: 'BLOCK' })
})

test('turns the notes on long conversations off', async () => {
  const { server, user } = openApp('/system', { ...base, 'PATCH /settings': settings({ summarize_history: false }) })
  await chooseOption(user, await screen.findByRole('combobox', { name: 'Notes on long conversations' }), 'Off')
  await user.click(screen.getByRole('button', { name: 'Save instructions' }))
  await waitFor(() => expect(server.calls('PATCH /settings')[0]?.body).toEqual({ summarize_history: false }))
})

test('checks the list of programming languages and saves it as names', async () => {
  const { server, user } = openApp('/system', { ...base, 'PATCH /settings': settings({ coding_languages: ['Java', 'C++'] }) })
  const list = await screen.findByLabelText('Programming languages')
  expect(list).toHaveValue('Java, Python')
  const type = async (text: string) => {
    await user.clear(list)
    await user.type(list, text)
    await user.click(screen.getByRole('button', { name: 'Save code settings' }))
  }
  await type(' , ')
  expect(await screen.findByText('Enter at least one name.')).toBeInTheDocument()
  await type('Java, java')
  expect(await screen.findByText('List each name once.')).toBeInTheDocument()
  await type('Java, <b>')
  expect(await screen.findByText(/Each starts with a letter/)).toBeInTheDocument()
  expect(server.calls('PATCH /settings')).toHaveLength(0)
  await type('Java,  C++ ,')
  await waitFor(() => expect(server.calls('PATCH /settings')[0]?.body).toEqual({ coding_languages: ['Java', 'C++'] }))
})
