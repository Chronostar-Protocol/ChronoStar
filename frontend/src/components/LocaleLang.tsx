'use client';

import { useEffect } from 'react';
import { useI18n, type Locale } from '@/lib/i18n';

const SUPPORTED_LOCALES: Locale[] = ['en', 'es'];

/**
 * Keeps <html lang> in sync with the active i18n locale.
 * The server renders lang="en"; once hydrated this applies the
 * persisted/selected locale and updates on every language change.
 * Unsupported locales fall back to English.
 */
export function LocaleLang() {
  const locale = useI18n((state) => state.locale);

  useEffect(() => {
    document.documentElement.lang = SUPPORTED_LOCALES.includes(locale) ? locale : 'en';
  }, [locale]);

  return null;
}
