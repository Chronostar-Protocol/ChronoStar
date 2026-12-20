import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { dictionaries, useI18n, type Locale } from '@/lib/i18n';
import { LocaleLang } from './LocaleLang';

describe('LocaleLang', () => {
  it('sets document language from the initial locale and updates on change', () => {
    useI18n.setState({ locale: 'es', t: dictionaries.es });
    render(<LocaleLang />);
    expect(document.documentElement.lang).toBe('es');

    act(() => useI18n.getState().setLocale('en'));
    expect(document.documentElement.lang).toBe('en');

    act(() => useI18n.getState().setLocale('es'));
    expect(document.documentElement.lang).toBe('es');
  });

  it('falls back to English for unsupported locales', () => {
    render(<LocaleLang />);
    act(() => useI18n.setState({ locale: 'fr' as Locale }));
    expect(document.documentElement.lang).toBe('en');
    useI18n.setState({ locale: 'en', t: dictionaries.en });
  });
});
