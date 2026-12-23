import { createRoot } from 'react-dom/client'
import { followOtherPages, restoreSession } from '@/api/session'
import { watchSystemTheme } from '@/api/theme'
import { Panel } from './panel'
import { followSession } from './workspace'
import '../index.css'

watchSystemTheme()
followOtherPages()
followSession()
void restoreSession()

createRoot(document.getElementById('root')!).render(<Panel />)
