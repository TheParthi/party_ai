import {
  Boxes,
  KeyRound,
  LayoutDashboard,
  Plug,
  ReceiptIndianRupee,
  ScrollText,
  ServerCog,
  Settings,
  Split,
  Users,
  type LucideIcon,
} from 'lucide-react'

export type NavItem = { to: string; label: string; icon: LucideIcon }

/** The order is fixed by the specification. The gaps between groups are spacing only. */
export const NAVIGATION: NavItem[][] = [
  [{ to: '/', label: 'Overview', icon: LayoutDashboard }],
  [
    { to: '/providers', label: 'AI Providers', icon: Plug },
    { to: '/keys', label: 'API Keys', icon: KeyRound },
    { to: '/models', label: 'AI Models', icon: Boxes },
    { to: '/routing', label: 'Model Routing', icon: Split },
    { to: '/usage', label: 'Usage & Billing', icon: ReceiptIndianRupee },
  ],
  [
    { to: '/users', label: 'Users', icon: Users },
    { to: '/system', label: 'System Configuration', icon: ServerCog },
    { to: '/audit-logs', label: 'Audit Logs', icon: ScrollText },
    { to: '/settings', label: 'Settings', icon: Settings },
  ],
]
