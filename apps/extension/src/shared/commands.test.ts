import { COMMANDS, readKeys } from './commands'
import { noteOnKeys, refuseKeys } from './key-rules'
import { setLocal } from './storage'

it('starts with keys that do not collide', () => {
  const keys = Object.fromEntries(COMMANDS.flatMap(({ command, keys }) => (keys ? [[command, keys]] : [])))
  expect(new Set(Object.values(keys)).size).toBe(Object.keys(keys).length)
  for (const { command, keys: own } of COMMANDS) if (own) expect(refuseKeys(command, own, keys)).toBeNull()
})

it('answers the whole page on Alt+X, and a part of it on Alt+Shift+X', async () => {
  const keys = await readKeys()
  expect([keys['capture-page'], keys['capture-region']]).toEqual(['Alt+X', 'Alt+Shift+X'])
})

it('keeps the keys a user chose before, also where a newer command would have them at first', async () => {
  await setLocal({ keys: { 'answer-selection': 'Alt+X' } })
  const keys = await readKeys()
  expect(keys['answer-selection']).toBe('Alt+X')
  expect('capture-page' in keys).toBe(false)
  expect(keys['capture-region']).toBe('Alt+Shift+X')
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
  ['Ctrl+PageDown', /for itself/],
  ['Ctrl+CapsLock', /some keyboards/],
  ['Alt+E', /Explain the selected text/],
])('refuses %s', (keys, reason) => {
  expect(refuseKeys('answer-selection', keys, { 'explain-selection': 'Alt+E' })).toMatch(reason)
})
it('accepts all others, also those that a browser uses, and says what they do there', () => {
  for (const keys of ['Ctrl+Shift+K', 'Alt+1', 'F8', 'Shift+F8', 'Ctrl+/']) {
    expect(refuseKeys('answer-selection', keys, {})).toBeNull()
    expect(noteOnKeys('answer-selection', keys)).toBeNull()
  }
  for (const [keys, note] of [['Ctrl+P', /print/], ['Ctrl+C', /copy/], ['Alt+Left', /go back/], ['Ctrl+Alt+Q', /type a character/]] as const) {
    expect(refuseKeys('answer-selection', keys, {})).toBeNull()
    expect(noteOnKeys('answer-selection', keys)).toMatch(note)
  }
  // Nobody has to be told about the keys that were there at first.
  for (const { command, keys } of COMMANDS) expect(noteOnKeys(command, keys ?? undefined)).toBeNull()
})
it('refuses keys that Chrome keeps for another command, because Chrome would get them first', () => {
  const inChrome = { 'open-assistant': 'Alt+Shift+O', 'ask-selection': 'Alt+Shift+Q', 'open-coding': '' }
  expect(refuseKeys('answer-selection', 'Alt+Shift+Q', {}, inChrome)).toMatch(/Chrome uses/)
  expect(refuseKeys('ask-selection', 'Alt+Shift+Q', {}, inChrome)).toBeNull()
})
