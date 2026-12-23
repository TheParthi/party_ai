// The manifest, with the reason for every permission in docs/extension/permissions.md.
import { readFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const icons = { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' }

const backend = new URL(process.env.VITE_BACKEND_URL || 'http://localhost:8200').origin

export const manifest = {
  manifest_version: 3,
  name: 'QuickAssist AI',
  short_name: 'QuickAssist',
  description: 'Ask about text, images and code without leaving the page. Works with your own QuickAssist server.',
  version,
  minimum_chrome_version: '120',
  icons,
  action: { default_title: 'QuickAssist AI', default_popup: 'popup.html', default_icon: icons },
  background: { service_worker: 'background.js', type: 'module' },
  side_panel: { default_path: 'panel.html' },
  permissions: ['activeTab', 'contextMenus', 'scripting', 'sidePanel', 'storage'],
  // The backend this copy was built for. Another address is asked for when it is saved in Settings.
  host_permissions: [`${backend}/*`],
  // Never requested at installation. See "Button on selected text" in Settings.
  optional_host_permissions: ['<all_urls>'],
  commands: {
    'open-assistant': { suggested_key: { default: 'Alt+Space', mac: 'Alt+Shift+Space' }, description: 'Open the assistant' },
    // Chrome on Windows keeps Alt+Shift+A and Alt+Shift+C for itself and would leave these two without keys.
    'capture-region': { suggested_key: { default: 'Alt+Shift+A', windows: 'Alt+Shift+S' }, description: 'Capture part of the page' },
    'ask-selection': { suggested_key: { default: 'Alt+Shift+Q' }, description: 'Ask about the selected text' },
    'open-coding': { suggested_key: { default: 'Alt+Shift+C', windows: 'Alt+Shift+K' }, description: 'Open coding mode' },
  },
  content_security_policy: {
    extension_pages:
      "default-src 'self'; script-src 'self'; object-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src http: https: data:; frame-src 'none'; base-uri 'none'; form-action 'none'",
  },
}
