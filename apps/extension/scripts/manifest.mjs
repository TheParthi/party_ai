// The manifest, with the reason for every permission in docs/extension/permissions.md.
import { readFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const icons = { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' }

const backend = new URL(process.env.VITE_BACKEND_URL || 'http://localhost:8200').origin

export const manifest = {
  manifest_version: 3,
  name: 'Party',
  short_name: 'Party',
  description: 'Ask about text, images and code without leaving the page. Works with your own Party server.',
  version,
  minimum_chrome_version: '120',
  icons,
  action: { default_title: 'Party', default_popup: 'popup.html', default_icon: icons },
  background: { service_worker: 'background.js', type: 'module' },
  // The shortcuts and the bar on selected text, on every site from installation. Before the scripts of the page, or they would
  // hear our keys first. Whoever works in a frame presses keys there; editors often write in one without an address.
  content_scripts: [{ matches: ['<all_urls>'], js: ['content/selection.js'], run_at: 'document_start', all_frames: true, match_origin_as_fallback: true }],
  // No `side_panel`: a panel named here would be there in every tab. It is opened for one tab at a time, see src/shared/panel.ts.
  permissions: ['activeTab', 'contextMenus', 'scripting', 'sidePanel', 'storage'],
  // The backend this copy was built for, and every site: the shortcuts and the bar have to be there before anything is
  // clicked, so `activeTab` is not enough. Nothing is read before the user presses a key or a button.
  host_permissions: [`${backend}/*`, '<all_urls>'],
  // Asked for when the user first listens to a meeting in a tab.
  optional_permissions: ['tabCapture'],
  // Chrome's own keys, for pages where the bar is off. Four at most can be suggested. The user's keys are in Settings, Shortcuts.
  commands: {
    'open-assistant': { suggested_key: { default: 'Alt+Space', mac: 'Alt+Shift+Space' }, description: 'Open the assistant' },
    // Chrome on Windows and Linux keeps Alt+Shift+A and Alt+Shift+C for itself and would leave these two without keys.
    'capture-region': { suggested_key: { default: 'Alt+Shift+A', windows: 'Alt+Shift+S', linux: 'Alt+Shift+S' }, description: 'Capture part of the page' },
    'capture-page': { description: 'Answer the whole page as a picture' },
    'ask-selection': { suggested_key: { default: 'Alt+Shift+Q' }, description: 'Ask about the selected text' },
    'open-coding': { suggested_key: { default: 'Alt+Shift+C', windows: 'Alt+Shift+K', linux: 'Alt+Shift+K' }, description: 'Open the Code tab' },
    'answer-selection': { description: 'Answer the selected question' },
    'explain-selection': { description: 'Explain the selected text' },
    'summarize-selection': { description: 'Summarize the selected text' },
    'rewrite-selection': { description: 'Rewrite the selected text' },
    'translate-selection': { description: 'Translate the selected text' },
    'generate-code': { description: 'Write a program for the selected problem' },
    'debug-code': { description: 'Find the problem in the selected code' },
    'analyse-image': { description: 'Explain the captured picture' },
    'toggle-panel': { description: 'Hide or show the panel' },
    'stop-answer': { description: 'Stop the answer' },
    'clear-conversation': { description: 'New conversation' },
  },
  content_security_policy: {
    extension_pages:
      "default-src 'self'; script-src 'self'; object-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src http: https: ws: wss: data:; frame-src 'none'; base-uri 'none'; form-action 'none'",
  },
}
