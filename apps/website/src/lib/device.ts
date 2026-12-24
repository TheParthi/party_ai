/** Party runs on computers. This only chooses the words; nothing is refused because of it. */
export type Device = 'windows' | 'phone' | 'other'

type Hints = Navigator & { userAgentData?: { mobile: boolean; platform: string } }

export function deviceOf(browser: Pick<Hints, 'userAgent' | 'maxTouchPoints' | 'userAgentData'> = navigator): Device {
  const { userAgent, maxTouchPoints, userAgentData } = browser
  if (userAgentData?.mobile || /Android|iPhone|iPod|Mobile/i.test(userAgent)) return 'phone'
  // An iPad says it is a Mac. A Mac has no touch screen.
  if (/iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'phone'
  return /Windows/.test(userAgentData?.platform ?? userAgent) ? 'windows' : 'other'
}

export const isEdge = (userAgent = navigator.userAgent) => /\bEdg\//.test(userAgent)
