import { LISTENING_PORT } from '~/shared/messages'

/** Marks the toolbar icon while the panel listens. The port closes with the panel, so the mark can never outlive it. */
export function showListening(port: chrome.runtime.Port) {
  const isOwnPage = port.sender?.id === chrome.runtime.id && port.sender.url?.startsWith(chrome.runtime.getURL(''))
  if (port.name !== LISTENING_PORT || !isOwnPage) return port.disconnect()
  const show = (text: string, title: string) => {
    void chrome.action.setBadgeText({ text })
    void chrome.action.setTitle({ title })
  }
  void chrome.action.setBadgeBackgroundColor({ color: '#b3261e' })
  void chrome.action.setBadgeTextColor({ color: '#ffffff' })
  show('ON', 'QuickAssist is listening')
  port.onDisconnect.addListener(() => show('', 'QuickAssist AI'))
}
