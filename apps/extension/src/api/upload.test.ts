import { uploadWith } from '@/api/upload'

class FakeRequest {
  static HEADERS_RECEIVED = 2
  static last: FakeRequest
  upload: { onprogress?: (event: object) => void } = {}
  headers: Record<string, string> = {}
  readyState = 0
  status = 0
  responseText = ''
  aborted = false
  onreadystatechange = () => {}
  onprogress = () => {}
  onload = () => {}
  onerror = () => {}
  onloadend = () => {}
  constructor() {
    FakeRequest.last = this
  }
  open() {}
  send() {}
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value
  }
  getResponseHeader = (name: string) => (name === 'Content-Type' ? 'text/event-stream' : null)
  abort() {
    this.aborted = true
  }
  answer(status: number) {
    this.status = status
    this.readyState = 2
    this.onreadystatechange()
  }
  receive(text: string) {
    this.responseText += text
    this.onprogress()
  }
}
beforeEach(() => vi.stubGlobal('XMLHttpRequest', FakeRequest))

it('reports what has been sent and passes the answer on while it arrives', async () => {
  const shares: number[] = []
  const pending = uploadWith((share) => shares.push(share))('http://x/a', { method: 'POST', headers: { Authorization: 'Bearer t' }, body: 'b' })
  const request = FakeRequest.last
  request.upload.onprogress!({ lengthComputable: true, loaded: 1, total: 4 })
  request.upload.onprogress!({ lengthComputable: true, loaded: 4, total: 4 })
  request.answer(200)
  const response = await pending
  expect(shares).toEqual([0.25, 1])
  expect(request.headers.authorization).toBe('Bearer t')
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  request.receive('one ')
  expect((await reader.read()).value).toBe('one ')
  request.receive('two')
  request.onload()
  expect((await reader.read()).value).toBe('two')
  expect((await reader.read()).done).toBe(true)
})

it('stops at once when the user stops it', async () => {
  const stop = new AbortController()
  const pending = uploadWith(() => {})('http://x/a', { signal: stop.signal })
  stop.abort()
  await expect(pending).rejects.toThrow()
  expect(FakeRequest.last.aborted).toBe(true)
})

it('says that the connection broke, before and during the answer', async () => {
  const early = uploadWith(() => {})('http://x/a', {})
  FakeRequest.last.onerror()
  await expect(early).rejects.toMatchObject({ code: 'network' })
  const late = uploadWith(() => {})('http://x/a', {})
  FakeRequest.last.answer(200)
  const response = await late
  FakeRequest.last.onerror()
  await expect(response.text()).rejects.toMatchObject({ code: 'network' })
})
