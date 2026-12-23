// Makes everything that is given to people, in release/<version>. Publishes nothing.
//   npm run release                    all packages
//   npm run release -- --no-desktop    without the Windows installer
// VITE_BACKEND_URL is the server address the extension starts with.
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
const run = (command, args, options = {}) => {
  const { status } = spawnSync(command, args, { cwd: root, stdio: 'inherit', ...options })
  if (status !== 0) throw new Error(`${command} ${args.join(' ')} failed`)
}
const node = (...args) => run(process.execPath, args)
const filesIn = (folder) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name))

if (git('status', '--porcelain')) throw new Error('There are changes that are not committed. A release must be something that can be found again.')
const out = join(root, 'release', version)
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

// The extension. Chrome and Edge take the same files; each store wants a package of its own.
const built = join(root, 'apps', 'extension', 'dist-release')
run(process.execPath, ['scripts/build.mjs'], { cwd: join(root, 'apps', 'extension'), env: { ...process.env, QA_OUT_DIR: 'dist-release' } })
const manifest = JSON.parse(readFileSync(join(built, 'manifest.json'), 'utf8'))
if (manifest.version !== version) throw new Error(`The extension says ${manifest.version}, the project ${version}`)
const secret = /AIza[\w-]{35}|\bAQ\.[\w-]{30,}|\bsk-[\w-]{32,}|\bxai-\w{32,}|\bgsk_\w{32,}|PRIVATE KEY-----/
for (const file of filesIn(built)) {
  if (file.endsWith('.map')) throw new Error(`${relative(built, file)} is only for developers`)
  if (secret.test(readFileSync(file, 'latin1'))) throw new Error(`${relative(built, file)} looks like it contains a key`)
}
const zip = `import os, sys, zipfile
folder, target = sys.argv[1:]
with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for path in sorted(os.path.join(at, name) for at, _, names in os.walk(folder) for name in names):
        # A fixed time, so that the same files give the same package.
        entry = zipfile.ZipInfo(os.path.relpath(path, folder).replace(os.sep, "/"), (2026, 1, 1, 0, 0, 0))
        entry.compress_type, entry.external_attr = zipfile.ZIP_DEFLATED, 0o644 << 16
        with open(path, "rb") as file:
            archive.writestr(entry, file.read())`
for (const store of ['chrome', 'edge']) node('infrastructure/scripts/py.mjs', '-c', zip, built, join(out, `quickassist-extension-${store}-${version}.zip`))
rmSync(built, { recursive: true, force: true })

// What a server needs: backend, admin panel, containers and guides, exactly as committed.
run('git', ['archive', '--format=zip', `--prefix=quickassist-server-${version}/`, `--output=${join(out, `quickassist-server-${version}.zip`)}`, 'HEAD'])

if (!process.env.npm_execpath) throw new Error('Start it with npm run release')
let signed = 'not built'
if (!process.argv.includes('--no-desktop')) {
  // The program takes its suggested address from another variable.
  run(process.execPath, [process.env.npm_execpath, 'run', '-s', 'build:desktop'], { env: { ...process.env, ...(process.env.VITE_BACKEND_URL && { QA_BACKEND_URL: process.env.VITE_BACKEND_URL }) } })
  const name = `QuickAssist AI_${version}_x64-setup.exe`
  cpSync(join(root, 'apps', 'desktop', 'src-tauri', 'target', 'release', 'bundle', 'nsis', name), join(out, name))
  signed = process.env.QA_SIGN_THUMBPRINT ? 'signed' : 'NOT SIGNED: Windows warns people who open it'
}

const packages = readdirSync(out).sort()
const sum = (name) => createHash('sha256').update(readFileSync(join(out, name))).digest('hex')
writeFileSync(join(out, 'SHA256SUMS.txt'), packages.map((name) => `${sum(name)}  ${name}\n`).join(''))
writeFileSync(
  join(out, 'RELEASE.txt'),
  [
    `QuickAssist AI ${version}`,
    `Commit: ${git('rev-parse', 'HEAD')}`,
    `Made: ${new Date().toISOString()}`,
    `Extension starts with the server ${process.env.VITE_BACKEND_URL || 'http://localhost:8200'}`,
    `Windows installer: ${signed}`,
    '',
    ...packages.map((name) => `${name}  ${(statSync(join(out, name)).size / 1e6).toFixed(2)} MB`),
    '',
  ].join('\n'),
)
console.log(readFileSync(join(out, 'RELEASE.txt'), 'utf8'))
