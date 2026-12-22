import { Brand } from './brand'

/** While the session is being restored. */
export function Splash() {
  return (
    <main className="grid min-h-dvh place-content-center justify-items-center gap-3 p-6">
      <Brand />
      <p role="status" className="text-sm text-muted">
        Opening the console
      </p>
    </main>
  )
}
