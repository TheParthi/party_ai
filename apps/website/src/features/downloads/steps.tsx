/** How to install each package. The order matters, so the steps are numbered. */
import type { ReactNode } from 'react'
import type { Download } from '../site/api'

type Platform = Download['platform']
const PAGES: Record<Exclude<Platform, 'WINDOWS'>, { browser: string; address: string }> = {
  CHROME: { browser: 'Chrome', address: 'chrome://extensions' },
  EDGE: { browser: 'Edge', address: 'edge://extensions' },
}

const windows = (file: string): ReactNode[] => [
  <>
    Open <Name>{file}</Name> from your Downloads folder.
  </>,
  <>
    Windows shows a blue notice, “Windows protected your PC”, because the installer is not signed yet. Press{' '}
    <B>More info</B>, then <B>Run anyway</B>. If you want to be sure first, compare the checksum on this page.
  </>,
  <>Follow the steps. It installs for your Windows user only and does not ask for administrator rights.</>,
  <>
    Start <B>Party</B> from the Start menu and sign in with this account. The bar appears at the top of the screen.
  </>,
]

const extension = (file: string, platform: Exclude<Platform, 'WINDOWS'>): ReactNode[] => {
  const { browser, address } = PAGES[platform]
  return [
    <>
      Right-click <Name>{file}</Name> in your Downloads folder and choose <B>Extract All</B>. Put the folder where it
      can stay: {browser} reads it at every start.
    </>,
    <>
      Type <Name>{address}</Name> in the address bar of {browser} and turn on <B>Developer mode</B>.
    </>,
    <>
      Press <B>Load unpacked</B> and choose the folder you extracted. This is needed until Party is in the store. It
      then works on every website, and sends nothing before you press a key or a button.
    </>,
    <>
      Open the puzzle icon in the toolbar and pin Party. Then press the Party icon, open the assistant and sign in with
      this account.
    </>,
  ]
}

const store: ReactNode[] = [
  <>Open the store page in Chrome or Edge and press the button that adds Party.</>,
  <>
    The browser says that Party can read and change your data on all websites. Its keys need this to work on every page.
    It sends nothing before you press a key or a button. Agree if that is fine for you.
  </>,
  <>Pin Party in the toolbar, press its icon, open the assistant and sign in with your account.</>,
]

export function Steps({ file }: { file: Pick<Download, 'platform' | 'file_name'> }) {
  return (
    <Numbered
      steps={file.platform === 'WINDOWS' ? windows(file.file_name) : extension(file.file_name, file.platform)}
    />
  )
}
export const StoreSteps = () => <Numbered steps={store} />

function Numbered({ steps }: { steps: ReactNode[] }) {
  return (
    <ol className="max-w-2xl list-none space-y-4">
      {steps.map((step, index) => (
        <li key={index} className="grid grid-cols-[2.25rem_minmax(0,1fr)]">
          <span aria-hidden className="text-lg font-semibold text-signal">
            {index + 1}
          </span>
          <p>{step}</p>
        </li>
      ))}
    </ol>
  )
}

const B = ({ children }: { children: ReactNode }) => <strong className="font-semibold">{children}</strong>
const Name = ({ children }: { children: ReactNode }) => (
  <span className="rounded-sm bg-under px-1.5 py-0.5 wrap-anywhere">{children}</span>
)
