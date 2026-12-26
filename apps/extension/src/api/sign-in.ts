/** The panel's side of signing in on the website. The service worker does it, see background/sign-in.ts; this asks and waits. */
import { ApiError } from '@ui/lib/http'
import { sendToBackground, type SignInBegun } from '~/shared/messages'
import { ownTab } from '~/shared/panel'

const ASK_AGAIN = 2_000
/** After "too many requests". */
const SLOWLY = 10_000

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer)
      reject(signal.reason as Error)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop)
      resolve()
    }, ms)
    signal.addEventListener('abort', stop, { once: true })
  })
}

/** Resolves when the session is kept. The server ends the waiting after some minutes, with `sign_in_over`. */
export async function signInWithBrowser(onCode: (code: string) => void, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  const begun = (await sendToBackground({ type: 'begin-sign-in', tabId: ownTab() })) as SignInBegun
  if (!begun.ok) throw new ApiError(begun.status ?? 0, begun.code ?? 'unknown', begun.problem)
  try {
    signal.throwIfAborted()
    onCode(begun.code)
    for (let wait = ASK_AGAIN; ; ) {
      await pause(wait, signal)
      const reply = await sendToBackground({ type: 'finish-sign-in' })
      if (reply.ok) return
      const { status = 0, code = 'unknown', problem } = reply
      // Not yet, or nobody answers at the moment. The person is busy on the website and can still confirm.
      if (code !== 'not_confirmed' && status !== 0 && status !== 429 && status < 500) throw new ApiError(status, code, problem)
      wait = status === 429 ? SLOWLY : ASK_AGAIN
    }
  } catch (error) {
    if (signal.aborted) await sendToBackground({ type: 'cancel-sign-in' })
    throw error
  }
}
