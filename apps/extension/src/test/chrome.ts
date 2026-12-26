/** A small stand-in for the parts of `chrome.*` that the extension uses. Browser tests use the real thing. */
type Changes = Record<string, chrome.storage.StorageChange>

export function event<Args extends unknown[]>() {
  const listeners = new Set<(...args: Args) => unknown>()
  return {
    addListener: (listener: (...args: Args) => unknown) => void listeners.add(listener),
    removeListener: (listener: (...args: Args) => unknown) => void listeners.delete(listener),
    dispatch: (...args: Args) => [...listeners].map((listener) => listener(...args)),
  }
}

function area() {
  let data: Record<string, unknown> = {}
  const onChanged = event<[Changes]>()
  const change = (changes: Changes) => {
    if (Object.keys(changes).length) queueMicrotask(() => onChanged.dispatch(changes))
  }
  const copy = <T>(value: T): T => (value === undefined ? value : (structuredClone(value) as T))
  return {
    onChanged,
    setAccessLevel: vi.fn(() => Promise.resolve()),
    get: (keys?: string | string[] | null) => {
      const names = keys == null ? Object.keys(data) : [keys].flat()
      return Promise.resolve(Object.fromEntries(names.filter((name) => name in data).map((name) => [name, copy(data[name])])))
    },
    set: (values: Record<string, unknown>) => {
      const changes: Changes = {}
      for (const [name, value] of Object.entries(values)) {
        if (JSON.stringify(data[name]) !== JSON.stringify(value)) changes[name] = { oldValue: data[name], newValue: copy(value) }
        data[name] = copy(value)
      }
      change(changes)
      return Promise.resolve()
    },
    remove: (keys: string | string[]) => {
      const changes: Changes = {}
      for (const name of [keys].flat()) {
        if (name in data) changes[name] = { oldValue: data[name] }
        delete data[name]
      }
      change(changes)
      return Promise.resolve()
    },
    clear: () => {
      change(Object.fromEntries(Object.entries(data).map(([name, oldValue]) => [name, { oldValue }])))
      data = {}
      return Promise.resolve()
    },
  }
}

export const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop'
export const TAB = { id: 7, windowId: 1, active: true, title: 'A page', url: 'https://example.com/page' } as chrome.tabs.Tab

export function installChrome() {
  const mock = {
    runtime: {
      id: EXTENSION_ID,
      getURL: (path: string) => `chrome-extension://${EXTENSION_ID}/${path}`,
      getManifest: () => ({ version: '0.0.0', host_permissions: ['http://localhost:8200/*'] }),
      onMessage: event<[unknown, chrome.runtime.MessageSender, (reply: unknown) => void]>(),
      onInstalled: event<[unknown]>(),
      onConnect: event<[unknown]>(),
      sendMessage: vi.fn(async (message: { type: string; tabId?: number | null }): Promise<unknown> => {
        // The service worker is not running in these tests, so its part happens here.
        if (message.type === 'renew-session') return (await import('~/api/tokens')).renewSession()
        if (message.type.endsWith('-sign-in')) {
          const { beginSignIn, cancelSignIn, finishSignIn } = await import('~/background/sign-in')
          if (message.type === 'begin-sign-in') return beginSignIn(message.tabId ?? null)
          if (message.type === 'finish-sign-in') return finishSignIn()
          await cancelSignIn()
        }
        return { ok: true }
      }),
      getContexts: vi.fn((): Promise<{ documentUrl?: string }[]> => Promise.resolve([])),
      openOptionsPage: vi.fn(() => Promise.resolve()),
    },
    storage: { local: area(), session: area() },
    tabs: {
      query: vi.fn(() => Promise.resolve([TAB])),
      get: vi.fn(() => Promise.resolve(TAB)),
      create: vi.fn(() => Promise.resolve(TAB)),
      sendMessage: vi.fn(() => Promise.resolve()),
      captureVisibleTab: vi.fn(() => Promise.resolve('data:image/png;base64,AAAA')),
      onRemoved: event<[number]>(),
      onActivated: event<[unknown]>(),
      onUpdated: event<[number, unknown, chrome.tabs.Tab]>(),
    },
    windows: { getCurrent: vi.fn(() => Promise.resolve({ id: TAB.windowId })) },
    scripting: {
      executeScript: vi.fn((): Promise<{ result?: unknown }[]> => Promise.resolve([{ result: undefined }])),
      getRegisteredContentScripts: vi.fn((): Promise<{ id: string }[]> => Promise.resolve([])),
      registerContentScripts: vi.fn(() => Promise.resolve()),
      updateContentScripts: vi.fn(() => Promise.resolve()),
      unregisterContentScripts: vi.fn(() => Promise.resolve()),
    },
    permissions: {
      onAdded: event<[unknown]>(),
      onRemoved: event<[unknown]>(),
      request: vi.fn(() => Promise.resolve(true)),
      remove: vi.fn(() => Promise.resolve(true)),
      contains: vi.fn(() => Promise.resolve(false)),
      getAll: vi.fn((): Promise<{ origins: string[] }> => Promise.resolve({ origins: ['http://localhost:8200/*'] })),
    },
    commands: {
      onCommand: event<[string, chrome.tabs.Tab | undefined]>(),
      getAll: vi.fn(() => Promise.resolve([{ name: 'open-assistant', shortcut: 'Alt+Space', description: 'Open the assistant' }])),
    },
    contextMenus: { onClicked: event<[unknown, chrome.tabs.Tab | undefined]>(), create: vi.fn(), removeAll: vi.fn(() => Promise.resolve()) },
    action: { setBadgeText: vi.fn(), setTitle: vi.fn(), setBadgeBackgroundColor: vi.fn(), setBadgeTextColor: vi.fn() },
    sidePanel: { open: vi.fn(() => Promise.resolve()), setOptions: vi.fn(() => Promise.resolve()) },
  }
  vi.stubGlobal('chrome', mock)
  return mock
}
export type ChromeMock = ReturnType<typeof installChrome>
export const chromeMock = () => chrome as unknown as ChromeMock
