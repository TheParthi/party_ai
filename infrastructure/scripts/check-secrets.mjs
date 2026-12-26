// Fails when a file Git tracks (or would add) looks like it contains a real secret.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root })
  .toString()
  .split('\0')
  .filter(Boolean)

const patterns = [
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Google auth key', /\bAQ\.[0-9A-Za-z_-]{30,}/],
  ['Secret of a Google client', /\bGOCSPX-[0-9A-Za-z_-]{20,}/],
  ['OpenAI key', /\bsk-(?!test-|fake-)[0-9A-Za-z_-]{32,}/],
  ['Grok or Groq key', /\b(xai-|gsk_)\w{32,}/],
  ['Razorpay live key', /\brzp_live_[0-9A-Za-z]{10,}/],
  ['Razorpay secret', /RAZORPAY_KEY_SECRET\s*[=:]\s*['"]?[0-9A-Za-z]{20,}/],
  ['Password of a mail server', /MAIL_PASSWORD[ \t]*[=:][ \t]*['"]?[^\s'"]{8,}/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[0-9A-Za-z]{36,}\b/],
]
const problems = []
for (const file of files) {
  if (/(^|\/)\.env($|\.)/.test(file) && !file.endsWith('.example')) problems.push(`${file}: environment file is not ignored`)
  let text
  try {
    text = readFileSync(join(root, file), 'utf8')
  } catch {
    continue // deleted in the working tree
  }
  for (const [name, pattern] of patterns) if (pattern.test(text)) problems.push(`${file}: possible ${name}`)
}
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`Secret scan: ${files.length} files, nothing found.`)
