import { useEffect, useState } from 'react'

type Connection = 'checking' | 'connected' | 'no-database' | 'unreachable'

const message: Record<Connection, string> = {
  checking: 'Checking the backend…',
  connected: 'The backend and database are running.',
  'no-database': 'The backend is running, but the database is not available.',
  unreachable: 'The backend is not reachable. Start it with npm run dev:backend.',
}

export function App() {
  const [connection, setConnection] = useState<Connection>('checking')
  useEffect(() => {
    fetch('/api/v1/health')
      .then(async (response) => {
        const body = (await response.json()) as { database?: string }
        setConnection(body.database === 'ok' ? 'connected' : body.database ? 'no-database' : 'unreachable')
      })
      .catch(() => setConnection('unreachable'))
  }, [])
  return (
    <main className="grid min-h-dvh place-content-center gap-2 p-6">
      <h1 className="text-2xl font-semibold">QuickAssist AI</h1>
      <p role="status">{message[connection]}</p>
    </main>
  )
}
