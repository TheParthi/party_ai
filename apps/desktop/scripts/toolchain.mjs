// Finds Rust, and the GNU compiler when that is the toolchain in use. Neither has to be on PATH.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

const gnu = process.env.QA_MINGW || join(process.env.LOCALAPPDATA ?? '', 'quickassist-dev', 'mingw64', 'bin')
const cargo = join(process.env.CARGO_HOME || join(homedir(), '.cargo'), 'bin')
const found = [gnu, cargo].filter(existsSync)
const name = Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH'

/** The environment for cargo and Tauri. Four jobs at most: linking WebView crates needs over 1 GB of memory each. */
export const environment = {
  CARGO_BUILD_JOBS: '4',
  ...process.env,
  [name]: [...found, process.env[name]].join(delimiter),
}
