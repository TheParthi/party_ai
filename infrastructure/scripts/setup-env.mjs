// Creates .env from .env.example with fresh random secrets. Never overwrites an existing .env.
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const target = join(root, '.env')
if (existsSync(target)) {
  console.log('.env already exists; left unchanged.')
  process.exit(0)
}
const dbPassword = randomBytes(18).toString('hex')
const values = {
  POSTGRES_PASSWORD: dbPassword,
  DATABASE_URL: `postgresql+asyncpg://quickassist:${dbPassword}@127.0.0.1:5544/quickassist`,
  JWT_SECRET: randomBytes(48).toString('base64url'),
  CREDENTIAL_ENCRYPTION_KEYS: `local1:${randomBytes(32).toString('base64')}`,
}
const text = readFileSync(join(root, '.env.example'), 'utf8').replace(/^([A-Z_]+)=$/gm, (line, key) =>
  key in values ? `${key}=${values[key]}` : line,
)
writeFileSync(target, text, { mode: 0o600 })
console.log('Created .env with new random secrets.')
