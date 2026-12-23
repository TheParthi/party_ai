// Stands between the application and the backend, so that a test can cut the connection and restore it.
import { connect, createServer } from 'node:net'

export async function startGate(port, backendPort) {
  let shut = false
  const sockets = new Set()
  const server = createServer((client) => {
    if (shut) return client.destroy()
    const backend = connect(backendPort, '127.0.0.1')
    for (const [from, to] of [[client, backend], [backend, client]]) {
      sockets.add(from)
      from.pipe(to)
      from.on('error', () => to.destroy())
      from.on('close', () => sockets.delete(from) && to.destroy())
    }
  })
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  return {
    origin: `http://127.0.0.1:${port}`,
    shut: () => {
      shut = true
      for (const socket of sockets) socket.destroy()
    },
    open: () => (shut = false),
    close: () => server.close(),
  }
}
