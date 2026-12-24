// Stands in for a mail server. It speaks as much SMTP as the backend needs, and keeps what it was given.
import { createServer } from 'node:net'

export async function startMail(port) {
  const user = 'help@party.example'
  const secret = 'mail-password-0123'
  const letters = []
  const server = createServer((socket) => {
    const say = (line) => socket.write(`${line}\r\n`)
    let [rest, to, lines] = ['', '', null]

    function hear(line) {
      if (lines && line !== '.') return lines.push(line)
      if (lines) {
        letters.push({ to, text: decode(lines.join('\n')) })
        lines = null
        return say('250 taken')
      }
      const [command, , proof] = line.split(' ')
      switch (command.toUpperCase()) {
        case 'EHLO':
          say('250-stand-in')
          return say('250 AUTH PLAIN')
        case 'AUTH':
          return Buffer.from(proof, 'base64').toString() === `\0${user}\0${secret}` ? say('235 welcome') : say('535 no')
        case 'RCPT':
          to = line.match(/<(.+)>/)[1]
          return say('250 ok')
        case 'DATA':
          lines = []
          return say('354 go on')
        case 'QUIT':
          say('221 bye')
          return socket.end()
        default:
          return say('250 ok')
      }
    }
    socket.on('error', () => {})
    socket.on('data', (data) => {
      const heard = (rest + data).split('\r\n')
      rest = heard.pop()
      heard.forEach(hear)
    })
    say('220 stand-in')
  })
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))

  return {
    env: {
      MAIL_HOST: '127.0.0.1',
      MAIL_PORT: String(port),
      MAIL_USER: user,
      MAIL_PASSWORD: secret,
      MAIL_FROM: user,
    },
    letters,
    /** The backend answers before it sends, so that nobody can tell from the time whether an account exists. */
    async next(count) {
      for (let i = 0; letters.length < count; i += 1) {
        if (i === 100) throw new Error(`Only ${letters.length} of ${count} emails arrived.`)
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      return letters[count - 1]
    },
    close: () => server.close(),
  }
}

/** Long lines, such as the one with the link, travel as quoted-printable. */
function decode(message) {
  const end = message.indexOf('\n\n')
  const [head, body] = [message.slice(0, end), message.slice(end + 2)]
  if (!/quoted-printable/i.test(head)) return body
  return body.replace(/=\n/g, '').replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
}
