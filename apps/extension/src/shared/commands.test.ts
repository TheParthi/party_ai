import { COMMANDS, readKeys, refuseKeys } from './commands'
import { setLocal } from './storage'

it('starts with keys that do not collide', () => {
  const keys = Object.fromEntries(COMMANDS.flatMap(({ command, keys }) => (keys ? [[command, keys]] : [])))
  expect(new Set(Object.values(keys)).size).toBe(Object.keys(keys).length)
  for (const { command, keys: own } of COMMANDS) if (own) expect(refuseKeys(command, own, keys)).toBeNull()
})

it('prefers the keys of the user, also when they want none', async () => {
  await setLocal({ keys: { 'answer-selection': 'Ctrl+Shift+Y', 'explain-selection': null } })
  const keys = await readKeys()
  expect(keys['answer-selection']).toBe('Ctrl+Shift+Y')
  expect('explain-selection' in keys).toBe(false)
  expect(keys['summarize-selection']).toBe('Alt+S')
})

it.each([
  ['A', /Ctrl or Alt/],
  ['Shift+A', /Ctrl or Alt/],
  ['Win+K', /Windows keeps/],
  ['Ctrl+T', /for itself/],
  ['Ctrl+C', /copying/],
  ['Alt+E', /Explain the selected text/],
])('refuses %s', (keys, reason) => {
  expect(refuseKeys('answer-selection', keys, { 'explain-selection': 'Alt+E' })).toMatch(reason)
})
it('accepts others', () => {
  for (const keys of ['Ctrl+Shift+K', 'Alt+1', 'F8', 'Shift+F8']) expect(refuseKeys('answer-selection', keys, {})).toBeNull()
})
