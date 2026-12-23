// Installs, starts, upgrades and removes the packaged program, for the current user only and without any window.
//   npm run bundle && npm run test:install
// It refuses to run when QuickAssist is installed already: that one belongs to the user.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const name = 'QuickAssist AI'
const { version } = JSON.parse(execFileSync(process.execPath, ['-p', 'JSON.stringify(require("./package.json"))'], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8' }))
const bundles = fileURLToPath(new URL('../src-tauri/target/release/bundle/nsis/', import.meta.url))
const setup = join(bundles, readdirSync(bundles).find((file) => file.includes(`_${version}_`) && file.endsWith('-setup.exe')))
const folder = join(process.env.LOCALAPPDATA, name)
const program = join(folder, 'QuickAssist.exe')
const menu = join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs', name)
const powershell = (command) => execFileSync('powershell', ['-NoProfile', '-Command', command], { encoding: 'utf8' }).trim()
const entry = () => powershell(`(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${name}' -ErrorAction Ignore).DisplayVersion; exit 0`)

if (existsSync(folder) || entry()) throw new Error(`${name} is installed for this user. This test would replace it, so it stops here.`)
process.env.QA_PROGRAM = program // read by app.mjs
const { clearProfile, openApp, readSettings, until, writeSettings } = await import('./app.mjs')

const step = async (what, action) => {
  const began = Date.now()
  await action()
  console.log(`  ok    ${what} (${Date.now() - began} ms)`)
}
const starts = async () => {
  const app = await openApp()
  try {
    await app.page.getByRole('button').first().waitFor()
  } finally {
    await app.close()
  }
}

let failure
try {
  await clearProfile()
  await step('installs for this user, without administrator rights', () => {
    execFileSync(setup, ['/S'])
    assert.deepEqual([existsSync(program), existsSync(join(folder, 'WebView2Loader.dll')), existsSync(join(folder, 'uninstall.exe'))], [true, true, true])
    assert.equal(entry(), version)
    assert.ok(existsSync(menu), 'the Start menu has it')
  })
  await step('the program carries its version and name', () => {
    assert.equal(powershell(`$v = (Get-Item '${program}').VersionInfo; "$($v.ProductName) $($v.ProductVersion)"`), `${name} ${version}`)
  })
  const signer = (file) => powershell(`(Get-AuthenticodeSignature '${file}').SignerCertificate.Subject`)
  await step(signer(setup) ? 'installer, program and uninstaller are signed by the same certificate' : 'nothing is signed, as the installer', () => {
    assert.deepEqual([signer(program), signer(join(folder, 'uninstall.exe'))], [signer(setup), signer(setup)])
  })
  await step('the installed program starts', starts)
  await step('installing over it keeps the settings', async () => {
    writeSettings({ backendUrl: 'http://127.0.0.1:8200', welcomed: true, startMinimized: false })
    execFileSync(setup, ['/S'])
    await starts()
    assert.equal(readSettings().welcomed, true)
    assert.equal(entry(), version)
  })
} catch (error) {
  failure = error
}
try {
  if (existsSync(join(folder, 'uninstall.exe')))
    await step('uninstalling removes the program, its entries and nothing else', async () => {
      execFileSync(join(folder, 'uninstall.exe'), ['/S'])
      // The uninstaller goes on in a copy of itself.
      await until(() => !existsSync(folder) && !existsSync(menu) && !entry(), 'the files to go', 20_000)
      assert.equal(readSettings().welcomed, true, 'settings stay unless the user asks for their removal')
    })
} catch (error) {
  failure ??= error
}
await clearProfile()
if (failure) console.log(`  FAIL  ${failure.stack}`)
process.exit(failure ? 1 : 0)
