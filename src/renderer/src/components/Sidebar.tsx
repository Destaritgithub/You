import { NAV_ITEMS, type NavKey } from '../navigation'
import { useI18n } from '../i18n'
import type { TranslationKey } from '../i18n/translations'

interface SidebarProps {
  active: NavKey
  onNavigate: (key: NavKey) => void
}

export default function Sidebar({ active, onNavigate }: SidebarProps): JSX.Element {
  const { t } = useI18n()
  return (
    <aside className="flex h-full w-60 flex-col border-r border-slate-200 bg-slate-900 text-slate-100">
      <div className="flex items-center gap-2 px-5 py-5">
        <span className="text-2xl">🎓</span>
        <div className="leading-tight">
          <div className="text-sm font-semibold">{t('app.title')}</div>
          <div className="text-xs text-slate-400">{t('app.subtitle')}</div>
        </div>
      </div>

      <nav className="flex-1 space-y-1 px-3">
        {NAV_ITEMS.map((item) => {
          const isActive = item.key === active
          return (
            <button
              key={item.key}
              onClick={() => onNavigate(item.key)}
              className={[
                'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition',
                isActive
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              ].join(' ')}
            >
              <span className="text-base">{item.icon}</span>
              <span>{t(`nav.${item.key}` as TranslationKey)}</span>
            </button>
          )
        })}
      </nav>

      <div className="px-5 py-4 text-[11px] text-slate-500">v0.1.0 · Phase 1</div>
    </aside>
  )
}
