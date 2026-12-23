import { chromeMock } from '@/test/chrome'
import { CANCEL_REGION } from '@/shared/messages'

/** The interface lives in a closed shadow root, so the tests keep a reference when it is made. */
let root: ShadowRoot
beforeEach(() => {
  const attach = Element.prototype.attachShadow
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init) {
    root = attach.call(this, init)
    return root
  })
  HTMLElement.prototype.showPopover = () => undefined
  document.body.innerHTML = '<p id="text">A paragraph worth asking about.</p><p id="dots">...</p><div id="box" contenteditable="true">Being written</div>'
  vi.resetModules()
})
const press = (name: string) =>
  [...root.querySelectorAll('button')].find((button) => (button.ariaLabel ?? button.getAttribute('aria-label') ?? button.textContent) === name)!

describe('the button on selected text', () => {
  const select = (id: string) => {
    const range = document.createRange()
    range.selectNodeContents(document.getElementById(id)!)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
  }

  it('is offered only for text that is worth asking about', async () => {
    const { meaningfulSelection } = await import('./selection')
    window.getSelection()!.removeAllRanges()
    expect(meaningfulSelection()).toBeNull()
    select('dots')
    expect(meaningfulSelection()).toBeNull()
    select('box')
    expect(meaningfulSelection()).toBeNull()
    select('text')
    expect(meaningfulSelection()).not.toBeNull()
  })
})

describe('choosing an area', () => {
  const sent = () => chromeMock().runtime.sendMessage.mock.calls.map(([message]) => message)
  const key = (init: KeyboardEventInit) => window.dispatchEvent(new KeyboardEvent('keydown', { ...init, cancelable: true }))
  // The script starts when it is injected.
  const start = () => import('./region')

  it('sends the area only after it was confirmed', async () => {
    await start()
    key({ key: 'ArrowRight' })
    expect(sent()).toEqual([])
    // A script of the page cannot press the button for the user.
    press('Use this area').click()
    expect(root.host.isConnected).toBe(true)
    key({ key: 'Enter' })
    const { innerWidth: width, innerHeight: height } = window
    const rect = { x: width / 4 + 10, y: height / 4, width: width / 2, height: height / 2 }
    await vi.waitFor(() => expect(sent()).toMatchObject([{ type: 'region-selected', rect }]))
    expect(root.host.isConnected).toBe(false)
  })

  it('works with the keyboard and ends with Escape', async () => {
    await start()
    key({ key: 'ArrowRight' })
    key({ key: 'ArrowRight', shiftKey: true })
    expect(root.querySelector('.size')!.textContent).toBe(`${window.innerWidth / 2 + 10} × ${window.innerHeight / 2}`)
    key({ key: 'Escape' })
    expect(sent()).toEqual([{ type: 'region-cancelled' }])
    expect(root.host.isConnected).toBe(false)
  })

  it('goes away without a word when the panel cancels it', async () => {
    await start()
    chromeMock().runtime.onMessage.dispatch(CANCEL_REGION, {}, () => undefined)
    expect(root.host.isConnected).toBe(false)
    expect(sent()).toEqual([])
  })
})
