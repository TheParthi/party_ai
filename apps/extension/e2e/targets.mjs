// Drives the real side panel and the real popup. Playwright does not list them as pages, so this talks to them
// through the DevTools protocol, and presses them with real mouse and keyboard events.
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function until(check, what, timeout = 10_000) {
  const end = Date.now() + timeout
  for (let error; ; ) {
    try {
      const found = await check()
      if (found) return found
    } catch (problem) {
      error = problem
    }
    if (Date.now() > end) throw new Error(`Timed out: ${what}${error ? ` (${error.message})` : ''}`)
    await pause(50)
  }
}

/** Runs in the page: the visible element with this name, topmost dialog or menu first. */
function find(selector, name) {
  const nameOf = (element) => {
    const label = element.getAttribute('aria-label') ?? element.labels?.[0]?.textContent
    return (label ?? element.textContent).replace(/\s+/g, ' ').trim()
  }
  const shown = (element) => element.checkVisibility() && element.getClientRects().length > 0
  const matches = (element) => (name.endsWith('*') ? nameOf(element).startsWith(name.slice(0, -1)) : nameOf(element) === name)
  const layer = [...document.querySelectorAll('[role=dialog],[role=alertdialog],[role=menu],[role=listbox]')].filter(shown).at(-1) ?? document
  return [...layer.querySelectorAll(selector)].find((element) => shown(element) && matches(element))
}
const CONTROLS = 'button,a,input,textarea,select,[role=tab],[role=menuitem],[role=menuitemradio],[role=option],[role=radio],[role=combobox],[role=switch]'

export async function attach(browser, match) {
  const targets = async () => (await browser.send('Target.getTargets')).targetInfos
  const target = await until(async () => (await targets()).find(({ url }) => url.includes(match)), `${match} to open`)
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId: target.targetId, flatten: false })
  const waiting = new Map()
  const log = []
  const requests = []
  const responses = []
  let last = 0
  const receive = (event) => {
    if (event.sessionId !== sessionId) return
    const { id, method, params, result, error } = JSON.parse(event.message)
    if (id) {
      // Nobody waits any more for an answer that came too late.
      if (!waiting.has(id)) return
      const { resolve, reject } = waiting.get(id)
      waiting.delete(id)
      return error ? reject(new Error(error.message)) : resolve(result)
    }
    if (method === 'Runtime.exceptionThrown') log.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text)
    if (method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(params.type)) {
      log.push(params.args.map((arg) => arg.value ?? arg.description).join(' '))
    }
    if (method === 'Log.entryAdded' && params.entry.level === 'error') log.push(`${params.entry.text} ${params.entry.url ?? ''}`)
    if (method === 'Network.requestWillBeSent') requests.push(params.request)
    if (method === 'Network.loadingFinished') {
      // Fails for a few kinds of request that have no body.
      send('Network.getResponseBody', { requestId: params.requestId }).then(({ body }) => responses.push(body), () => undefined)
    }
  }
  browser.on('Target.receivedMessageFromTarget', receive)
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++last
      // Chrome never answers some commands, such as a screenshot of a panel that is out of sight.
      const timer = setTimeout(() => waiting.delete(id) && reject(new Error(`Chrome did not answer ${method}`)), 60_000)
      const settle = (done) => (value) => clearTimeout(timer) || done(value)
      waiting.set(id, { resolve: settle(resolve), reject: settle(reject) })
      browser.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) }).catch(reject)
    })
  for (const domain of ['Runtime', 'Log', 'Network', 'Page']) await send(`${domain}.enable`)

  const evaluate = async (action, ...args) => {
    const expression = `(${action})(${args.map((arg) => JSON.stringify(arg)).join(',')})`
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  const text = () => evaluate(() => document.body.innerText)
  const describe = (error, log) => text().then((seen) => new Error(`${error.message}\n--- on screen ---\n${seen}\n--- log ---\n${log.join('\n')}`))
  const seen = (expected, timeout) =>
    until(async () => {
      const now = await text()
      return typeof expected === 'string' ? now.includes(expected) : expected.test(now)
    }, `"${expected}" on screen`, timeout).catch(async (error) => {
      throw await describe(error, log)
    })
  const locate = (name, enabled = true) =>
    evaluate(
      `(selector, name, enabled) => {
        const element = (${find})(selector, name)
        if (!element || (enabled && (element.disabled || element.ariaDisabled === 'true'))) return null
        element.scrollIntoView({ block: 'nearest' })
        const box = element.getBoundingClientRect()
        const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
        const top = document.elementFromPoint(x, y)
        return element.contains(top) || top?.contains(element) ? { x, y } : null
      }`,
      CONTROLS,
      name,
      enabled,
    )
  const click = async (name) => {
    // Pressed once it stands still, as an answer above it can still be moving it.
    let before
    const settled = async () => {
      const now = await locate(name)
      const same = now && before && now.x === before.x && now.y === before.y
      before = now
      return same && now
    }
    const { x, y } = await until(settled, `"${name}" to be pressable`).catch(async (error) => {
      throw await describe(error, log)
    })
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 })
    }
  }
  const press = async (key, code = key, modifiers = 0) => {
    const windowsVirtualKeyCode = { Enter: 13, Escape: 27, a: 65, Backspace: 8, ArrowRight: 39 }[key]
    const typed = key === 'Enter' ? { text: '\r' } : {}
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, modifiers, windowsVirtualKeyCode, ...typed })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers, windowsVirtualKeyCode })
  }
  const fill = async (name, value) => {
    await click(name)
    await evaluate(() => document.activeElement.select())
    await (value ? send('Input.insertText', { text: value }) : press('Backspace'))
  }
  return {
    send,
    evaluate,
    text,
    seen,
    click,
    fill,
    press,
    log,
    requests,
    /** The body of every finished response. */
    responses,
    has: async (name) => Boolean(await locate(name, false)),
    canPress: async (name) => Boolean(await locate(name)),
    gone: (name) => until(async () => !(await locate(name, false)), `"${name}" to go away`),
    screenshot: async () => Buffer.from((await send('Page.captureScreenshot')).data, 'base64'),
    closed: () => until(async () => !(await targets()).some(({ targetId }) => targetId === target.targetId), `${match} to close`),
  }
}

/** Presses a button inside a closed shadow root on a web page, where page scripts and Playwright cannot look. */
export async function pageOverlay(page) {
  const session = await page.context().newCDPSession(page)
  await session.send('DOM.enable')
  const buttons = async () => {
    const found = []
    const textOf = (node) => node.nodeValue || (node.children ?? []).map(textOf).join('')
    const walk = (node, inside) => {
      if (inside && node.nodeName === 'BUTTON') {
        const at = node.attributes.indexOf('aria-label')
        found.push({ nodeId: node.nodeId, name: at < 0 ? textOf(node) : node.attributes[at + 1] })
      }
      for (const child of node.children ?? []) walk(child, inside)
      for (const root of node.shadowRoots ?? []) walk(root, inside || root.shadowRootType === 'closed')
    }
    walk((await session.send('DOM.getDocument', { depth: -1, pierce: true })).root, false)
    return found
  }
  const box = async (name) => {
    const button = (await buttons()).find((candidate) => candidate.name === name)
    if (!button) return null
    const { model } = await session.send('DOM.getBoxModel', { nodeId: button.nodeId }).catch(() => ({}))
    return model && { x: (model.border[0] + model.border[2]) / 2, y: (model.border[1] + model.border[5]) / 2 }
  }
  const nodes = async (matches) => {
    const found = []
    const walk = (node, inside) => {
      if (inside && matches(node)) found.push(node)
      for (const child of node.children ?? []) if (node.nodeName !== 'STYLE') walk(child, inside)
      for (const root of node.shadowRoots ?? []) walk(root, inside || root.shadowRootType === 'closed')
    }
    walk((await session.send('DOM.getDocument', { depth: -1, pierce: true })).root, false)
    return found
  }
  return {
    /** All words our interface shows on the page. */
    text: async () => (await nodes((node) => node.nodeName === '#text')).map((node) => node.nodeValue).join(' '),
    /** Where the element with this class is, or null. */
    area: async (name) => {
      const [node] = await nodes(({ attributes = [] }) => attributes[attributes.indexOf('class') + 1]?.split(' ').includes(name) && attributes.includes('class'))
      const { model } = node ? await session.send('DOM.getBoxModel', { nodeId: node.nodeId }).catch(() => ({})) : {}
      if (!model) return null
      const [left, top, right, , , bottom] = model.border
      return { left, top, right, bottom, width: right - left, height: bottom - top }
    },
    /** How many elements with this name our interface has on the page. */
    count: async (name) => (await nodes((node) => node.nodeName.toLowerCase() === name)).length,
    names: async () => {
      const shown = []
      for (const { name } of await buttons()) if (await box(name)) shown.push(name)
      return shown
    },
    click: async (name) => {
      const find = () => until(() => box(name), `"${name}" on the page`)
      await find()
      // Until Chrome has drawn the box, a click over a frame of another website still goes to that frame.
      await page.waitForTimeout(100)
      const { x, y } = await find()
      await page.mouse.click(x, y)
    },
  }
}
