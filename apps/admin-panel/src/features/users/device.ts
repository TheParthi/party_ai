import type { Schema } from '@quickassist/shared-types'

const PROGRAMS: Record<Schema<'Client'>, string> = {
  web: 'Admin panel',
  website: 'Website',
  extension: 'Browser extension',
  desktop: 'Windows app',
}
const BROWSERS: [RegExp, string][] = [
  [/Edg\//, 'Edge'],
  [/OPR\//, 'Opera'],
  [/Firefox\//, 'Firefox'],
  [/HeadlessChrome\//, 'Automated Chrome'],
  [/Chrome\//, 'Chrome'],
  [/Safari\//, 'Safari'],
]
const SYSTEMS: [RegExp, string][] = [
  [/Android/, 'Android'],
  [/iPhone|iPad/, 'iOS'],
  [/Windows/, 'Windows'],
  [/Mac OS X/, 'macOS'],
  [/Linux/, 'Linux'],
]

/** "Website, Chrome on Windows" */
export function describeSession({ client, user_agent }: Pick<Schema<'SessionOut'>, 'client' | 'user_agent'>) {
  // Sessions from before the programs were told apart have no name. The application's device adds nothing.
  if (!client) return describeDevice(user_agent)
  return client === 'desktop' ? PROGRAMS.desktop : `${PROGRAMS[client]}, ${describeDevice(user_agent)}`
}

/** "Chrome on Windows". Anything unknown is shown as it was sent. */
export function describeDevice(userAgent: string | null) {
  if (!userAgent) return 'Unknown device'
  const browser = BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1]
  const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1]
  if (browser && system) return `${browser} on ${system}`
  return browser ?? system ?? userAgent.slice(0, 60)
}
