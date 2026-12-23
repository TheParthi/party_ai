/**
 * What is particular about each meeting service. The sound comes from Chrome and is the same for all of them, so nothing
 * here depends on how their pages are built, which changes without notice.
 */
import type { MeetingPlace } from '@/platform'

type Service = {
  name: string
  isHere: (url: URL) => boolean
  /** The page is the meeting itself, not the way there. */
  isMeeting: (url: URL) => boolean
  /** The part of the tab's title that names the meeting. */
  title: (title: string) => string
  before: string
  during: string
}

const MUTED = 'Muting yourself there does not mute QuickAssist. Use Pause for that.'
const TEAMS_HOSTS = ['teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft']

export const SERVICES: Service[] = [
  {
    name: 'Google Meet',
    isHere: ({ host }) => host === 'meet.google.com',
    isMeeting: ({ pathname }) => /^\/([a-z]{3}-[a-z]{4}-[a-z]{3}|lookup\/.+)$/.test(pathname),
    title: (title) => title.replace(/^Meet\s*[-–:]\s*/, '').replace(/^(Google )?Meet$/, ''),
    before: 'Open the meeting in this tab first, then start.',
    during: MUTED,
  },
  {
    name: 'Microsoft Teams',
    isHere: ({ host }) => TEAMS_HOSTS.includes(host),
    // Teams is one page for everything, and keeps the same address during a call.
    isMeeting: () => true,
    title: (title) => title.replace(/^\(\d+\)\s*/, '').replace(/\s*\|\s*Microsoft Teams.*$/, '').replace(/^Microsoft Teams.*$/, ''),
    before: '',
    during: `Join in the browser. The Teams app is outside Chrome and cannot be heard from here. ${MUTED}`,
  },
]

const OTHER: MeetingPlace = {
  name: 'Listen to this tab',
  title: '',
  hint: `Works with any tab that plays sound, for example a meeting in Zoom's or Webex's web page. ${MUTED}`,
}
/** Chrome hides the address of a page until the user presses the icon there. */
const UNKNOWN: MeetingPlace = {
  name: 'Listen to a meeting',
  title: '',
  hint: 'Open the tab with the meeting, press the QuickAssist icon in the toolbar, and choose “Listen to this meeting”.',
}

export function placeOf({ url, title = '' }: { url?: string; title?: string }): MeetingPlace {
  if (!url || !URL.canParse(url)) return UNKNOWN
  const address = new URL(url)
  const service = SERVICES.find(({ isHere }) => isHere(address))
  if (!service) return { ...OTHER, title }
  return { name: service.name, title: service.title(title), hint: service.isMeeting(address) ? service.during : service.before }
}
