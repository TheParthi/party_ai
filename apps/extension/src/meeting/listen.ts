/**
 * Takes the sound of the meeting's tab and of the microphone, with Chrome's own permission for each. Chrome marks the tab
 * for as long as that lasts, and the toolbar icon carries a badge.
 */
import { logError } from '@/shared/log'
import type { Listening, ListeningHandlers, SoundSource } from '@/platform'
import { activeTab } from '~/shared/tabs'
import { LISTENING_PORT } from '~/shared/messages'
import { SpeechSocket } from './socket'

/** What the server takes. */
const RATE = 16_000

const NOT_INVOKED = 'Chrome has not given QuickAssist access to this tab yet. Press the QuickAssist icon in the toolbar while the meeting is open, and choose “Listen to this meeting”.'
const NO_MICROPHONE = 'QuickAssist may not use the microphone yet. Allow it in the tab that has just opened, then start again.'
const MICROPHONE_REFUSED = 'The microphone is blocked for QuickAssist. Allow it in Chrome under Settings, Privacy and security, Site settings, Microphone.'

async function tabSound(tabId: number): Promise<MediaStream> {
  try {
    const id = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId })
    // Chrome's own way to name a tab, which the standard types do not know.
    const audio = { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: id } } as MediaTrackConstraints
    return await navigator.mediaDevices.getUserMedia({ audio })
  } catch (error) {
    if (/active stream/i.test(String(error))) throw new Error('Another program or extension is already listening to this tab.')
    logError('tab sound', error)
    throw new Error(NOT_INVOKED)
  }
}

async function microphoneSound(): Promise<MediaStream> {
  const { state } = await navigator.permissions.query({ name: 'microphone' })
  if (state === 'denied') throw new Error(MICROPHONE_REFUSED)
  // Chrome does not ask inside a side panel.
  if (state === 'prompt') {
    await chrome.tabs.create({ url: chrome.runtime.getURL('microphone.html') })
    throw new Error(NO_MICROPHONE)
  }
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  } catch (error) {
    throw new Error((error as Error).name === 'NotFoundError' ? 'No microphone is connected.' : 'The microphone could not be used. Another program may be using it alone.')
  }
}

export async function listen(sources: SoundSource[], handlers: ListeningHandlers): Promise<Listening> {
  const wantsTab = sources.includes('MEETING')
  // First of all, while this still counts as the user's click.
  if (wantsTab && !(await chrome.permissions.request({ permissions: ['tabCapture'] }))) {
    throw new Error('Without this permission QuickAssist cannot hear the tab. You can still listen with the microphone alone.')
  }
  const tab = await activeTab()
  const streams: MediaStream[] = []
  const contexts: AudioContext[] = []
  let port: chrome.runtime.Port | null = null
  const release = () => {
    for (const stream of streams.splice(0)) for (const track of stream.getTracks()) track.stop()
    for (const context of contexts.splice(0)) void context.close()
    port?.disconnect()
    port = null
  }
  const socket = new SpeechSocket(sources, {
    onEvent: handlers.onEvent,
    onEnd: (problem) => {
      release()
      handlers.onEnd(problem)
    },
  })
  try {
    // The microphone first: when Chrome has to ask for it, the tab stays untouched.
    const found = new Map<SoundSource, MediaStream>()
    for (const source of [...sources].sort((a) => (a === 'MICROPHONE' ? -1 : 1))) {
      const stream = source === 'MEETING' ? await tabSound(tab.id!) : await microphoneSound()
      streams.push(stream)
      found.set(source, stream)
    }
    const context = new AudioContext({ sampleRate: RATE })
    contexts.push(context)
    await context.audioWorklet.addModule(chrome.runtime.getURL('sound.js'))
    sources.forEach((source, index) => {
      const stream = found.get(source)!
      const node = new AudioWorkletNode(context, 'quickassist-sound', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit', processorOptions: { index } })
      node.port.onmessage = ({ data }) => socket.send(new Uint8Array(data as ArrayBuffer))
      context.createMediaStreamSource(stream).connect(node)
      stream.getAudioTracks()[0]!.onended = () =>
        socket.fail(source === 'MEETING' ? 'The tab with the meeting was closed or left, so listening has ended.' : 'The microphone was disconnected, so listening has ended.')
    })
    const meeting = found.get('MEETING')
    if (meeting) {
      // Chrome silences a tab that is listened to. This lets the user go on hearing it.
      const speaker = new AudioContext()
      contexts.push(speaker)
      speaker.createMediaStreamSource(meeting).connect(speaker.destination)
    }
    // The service worker shows the badge for as long as this port is open, even if the panel is closed or crashes.
    port = chrome.runtime.connect({ name: LISTENING_PORT })
    socket.start()
  } catch (error) {
    release()
    throw error
  }
  return {
    pause: () => socket.pause(),
    resume: () => socket.resume(),
    // The sound ends now. Only the last words are still waited for.
    stop: () => {
      release()
      socket.stop()
    },
  }
}
