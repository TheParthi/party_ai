import { chromeMock, event } from '~/test/chrome'

/** The box obeys only real clicks, and a test cannot make one. */
const { pressed } = vi.hoisted(() => ({ pressed: new WeakMap<Element, () => void>() }))
vi.mock('@/shared/layer', async (original) => {
  const layer = await original<typeof import('@/shared/layer')>()
  const button: typeof layer.button = (html, options) => {
    const made = layer.button(html, options)
    pressed.set(made, options.onClick)
    return made
  }
  return { ...layer, button }
})

/** The interface lives in a closed shadow root, so the tests keep a reference when it is made. */
let root: ShadowRoot
let ports: { postMessage: ReturnType<typeof vi.fn>; onMessage: ReturnType<typeof event<[unknown]>> }[]
let plans: unknown
const PRO = { id: '11111111-0000-4000-8000-000000000001', name: 'Pro', price: '₹499 for 30 days', contents: '500 text answers', isRecommended: true }
const SMALL = { ...PRO, id: '11111111-0000-4000-8000-000000000002', name: 'Small', price: '₹199 for 30 days', isRecommended: false }

beforeEach(async () => {
  const attach = Element.prototype.attachShadow
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init) {
    root = attach.call(this, init)
    return root
  })
  HTMLElement.prototype.showPopover = () => undefined
  ports = []
  plans = { ok: true, isCovered: false, verb: 'Buy', plans: [SMALL, PRO] }
  Object.assign(chromeMock().runtime, {
    connect: () => {
      const port = { postMessage: vi.fn(), onMessage: event<[unknown]>(), onDisconnect: event<[]>(), disconnect: vi.fn() }
      ports.push(port)
      return port
    },
  })
  chromeMock().runtime.sendMessage.mockImplementation(({ type }: { type: string }) => Promise.resolve(type === 'read-plans' ? plans : { ok: true }))
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
  vi.resetModules()
  const { showAnswer } = await import('./answer')
  showAnswer('EXPLAIN', { text: 'Some text', title: '', url: '' }, () => ({ left: 0, right: 9, top: 0, bottom: 9 }))
})
afterEach(async () => {
  ;(globalThis as { quickassistAnswer?: { close: () => void } }).quickassistAnswer?.close()
  delete (globalThis as { quickassistAnswer?: unknown }).quickassistAnswer
  vi.useRealTimers()
})

const nameOf = (one: Element) => one.getAttribute('aria-label') ?? one.textContent
const names = () => [...root.querySelectorAll('.body button, .foot button')].map(nameOf)
const find = (name: string) => [...root.querySelectorAll('button')].find((one) => nameOf(one) === name)!
const press = (name: string) => pressed.get(find(name))!()
const sent = (type: string) => chromeMock().runtime.sendMessage.mock.calls.map(([message]) => message).filter((message) => message.type === type)
const useUp = () => ports.at(-1)!.onMessage.dispatch({ type: 'error', help: 'plans', message: 'You have used all 20.' })

it('shows the plans in the box when the plan is used up, and opens the one that is chosen', async () => {
  useUp()
  await vi.waitFor(() => expect(names()).toEqual(['Buy Small', 'Buy Pro', 'Try again']))
  expect(sent('read-plans')).toEqual([{ type: 'read-plans', kind: 'TEXT' }])
  expect(root.querySelector('.body')!.textContent).toContain('You have used all 20.')
  expect(root.querySelector('.plans')!.textContent).toContain('Pro, ₹499 for 30 days')
  expect(find('Buy Pro').className).toBe('main')
  press('Buy Pro')
  expect(sent('open-plans')).toEqual([{ type: 'open-plans', plan: PRO.id }])
})

it('writes the answer when the person comes back with a plan, and stops looking then', async () => {
  useUp()
  await vi.waitFor(() => expect(names()).toContain('Buy Pro'))
  vi.advanceTimersByTime(20_000)
  // Nobody has gone to buy anything, so it does not keep asking.
  expect(sent('read-plans')).toHaveLength(1)
  window.dispatchEvent(new Event('focus'))
  await vi.waitFor(() => expect(sent('read-plans')).toHaveLength(2))
  expect(ports).toHaveLength(1)
  press('Buy Pro')
  plans = { ...(plans as object), isCovered: true }
  await new Promise((resolve) => setTimeout(resolve))
  vi.advanceTimersByTime(5_000)
  await vi.waitFor(() => expect(ports).toHaveLength(2))
  expect(ports[1]!.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'selection', action: 'EXPLAIN' }))
  expect(root.querySelector('.plans')).toBeNull()
  vi.advanceTimersByTime(20_000)
  window.dispatchEvent(new Event('focus'))
  expect(sent('read-plans')).toHaveLength(3)
})

it('offers nothing to buy where there is nothing, and the prices where they cannot be read', async () => {
  plans = { ok: true, isCovered: false, verb: 'Buy', plans: [] }
  useUp()
  await vi.waitFor(() => expect(sent('read-plans')).toHaveLength(1))
  await Promise.resolve()
  expect(names()).toEqual(['Try again'])
  plans = { ok: false, problem: 'No.' }
  press('Try again')
  useUp()
  await vi.waitFor(() => expect(names()).toEqual(['See plans', 'Try again']))
  press('See plans')
  expect(sent('open-plans')).toEqual([{ type: 'open-plans', plan: undefined }])
})
