// Single source of truth for the sidebar navigation items.
export type NavKey =
  | 'dashboard'
  | 'students'
  | 'groups'
  | 'videos'
  | 'live'
  | 'reports'
  | 'settings'

export interface NavItem {
  key: NavKey
  label: string
  icon: string // emoji keeps Phase 1 dependency-free; swapped for an icon set later
}

export const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', label: 'Dashboard', icon: '📊' },
  { key: 'students', label: 'Students', icon: '👩‍🎓' },
  { key: 'groups', label: 'Groups', icon: '👥' },
  { key: 'videos', label: 'Videos', icon: '🎬' },
  { key: 'live', label: 'Live Control', icon: '🎛️' },
  { key: 'reports', label: 'Reports', icon: '📈' },
  { key: 'settings', label: 'Settings', icon: '⚙️' }
]
