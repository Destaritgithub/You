import { useState } from 'react'
import Sidebar from './components/Sidebar'
import { type NavKey } from './navigation'
import { ToastProvider } from './context/Toast'
import { ConfirmProvider } from './context/Confirm'
import { ThemeProvider } from './context/Theme'
import { I18nProvider } from './i18n'
import AuthGate from './AuthGate'
import Dashboard from './pages/Dashboard'
import Students from './pages/Students'
import Groups from './pages/Groups'
import Videos from './pages/Videos'
import LiveControl from './pages/LiveControl'
import Reports from './pages/Reports'
import Settings from './pages/Settings'

// Lightweight, dependency-free page switching keyed off the sidebar.
const PAGES: Record<NavKey, () => JSX.Element> = {
  dashboard: Dashboard,
  students: Students,
  groups: Groups,
  videos: Videos,
  live: LiveControl,
  reports: Reports,
  settings: Settings
}

export default function App(): JSX.Element {
  const [active, setActive] = useState<NavKey>('dashboard')
  const Page = PAGES[active]

  return (
    <ThemeProvider>
      <I18nProvider>
        <ToastProvider>
          <ConfirmProvider>
            <AuthGate>
              <div className="flex h-full w-full bg-slate-100 text-slate-900">
                <Sidebar active={active} onNavigate={setActive} />
                <main className="h-full flex-1 overflow-auto p-8">
                  <Page />
                </main>
              </div>
            </AuthGate>
          </ConfirmProvider>
        </ToastProvider>
      </I18nProvider>
    </ThemeProvider>
  )
}
