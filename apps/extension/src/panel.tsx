import { createRoot } from 'react-dom/client'
import { followOtherPages, restoreSession } from '@/api/session'
import { watchSystemTheme } from '@/api/theme'
import { Panel } from '@/panel/panel'
import { followSession } from '@/panel/workspace'
import '@/index.css'
import { followKeys } from './shared/panel-keys'

watchSystemTheme()
followKeys()
followOtherPages()
followSession()
void restoreSession()

createRoot(document.getElementById('root')!).render(<Panel />)
