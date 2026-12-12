import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { ES } from './es';
import { EN } from './en';

export type Locale = 'es' | 'en';
export type Dictionary = Record<string, string>;

export const DICTIONARIES: Readonly<Record<Locale, Dictionary>> = { es: ES, en: EN };

/**
 * Translates a key with `{param}` interpolation. Falls back to Spanish, then the key itself,
 * so a missing translation never breaks the UI.
 */
export function translate(locale: Locale, key: string, params?: Record<string, string | number>): string {
  const raw = DICTIONARIES[locale][key] ?? ES[key] ?? key;
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, k: string) => (params[k] !== undefined ? String(params[k]) : `{${k}}`));
}

export type TFunction = (key: string, params?: Record<string, string | number>) => string;

const LocaleContext = createContext<Locale>('es');

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}

export function useT(): TFunction {
  const locale = useContext(LocaleContext);
  return useMemo(() => (key: string, params?: Record<string, string | number>) => translate(locale, key, params), [locale]);
}

/** Detects the initial locale from the browser when no preference is saved yet. */
export function detectBrowserLocale(): Locale {
  try {
    const lang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
    return lang.toLowerCase().startsWith('es') ? 'es' : lang ? 'en' : 'es';
  } catch {
    return 'es';
  }
}
