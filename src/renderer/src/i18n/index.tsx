import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { DICTS, en, type Lang, type TranslationKey } from './translations'

interface I18nApi {
  lang: Lang
  setLang: (lang: Lang) => void
  t: (key: TranslationKey) => string
}

const I18nContext = createContext<I18nApi | null>(null)

export function useI18n(): I18nApi {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('useI18n must be used within I18nProvider')
  return ctx
}

const STORAGE_KEY = 'cvc.lang'

function readInitial(): Lang {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    if (v === 'en' || v === 'am') return v
  } catch {
    /* ignore */
  }
  return 'en'
}

export function I18nProvider({ children }: { children: ReactNode }): JSX.Element {
  const [lang, setLangState] = useState<Lang>(readInitial)

  // On first load, reconcile with the stored DB setting if localStorage was empty.
  useEffect(() => {
    let cancelled = false
    try {
      if (localStorage.getItem(STORAGE_KEY)) return
    } catch {
      /* ignore */
    }
    window.api
      .getSettings()
      .then((rows) => {
        const v = rows.find((r) => r.key === 'language')?.value
        if (!cancelled && (v === 'en' || v === 'am')) setLangState(v)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  const setLang = (next: Lang): void => {
    setLangState(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      /* ignore */
    }
    void window.api.updateSetting('language', next).catch(() => {})
  }

  const t = useCallback(
    (key: TranslationKey): string => DICTS[lang][key] ?? en[key] ?? key,
    [lang]
  )

  return <I18nContext.Provider value={{ lang, setLang, t }}>{children}</I18nContext.Provider>
}
