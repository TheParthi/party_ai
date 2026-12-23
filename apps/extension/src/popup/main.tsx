import { createRoot } from 'react-dom/client'
import { restoreSession } from '@/api/session'
import { Popup } from './popup'
import '../index.css'

void restoreSession()

createRoot(document.getElementById('root')!).render(<Popup />)
