import { describe, expect, it } from 'vitest';
import { dictionaries, useI18n } from './i18n';

describe('useI18n locale store', () => {
  it('defaults to English and switches locale state', () => {
    useI18n.setState({ locale: 'en', t: dictionaries.en });
    expect(useI18n.getState().t.nav.dashboard).toBe('Dashboard');

    useI18n.getState().setLocale('es');
    expect(useI18n.getState().locale).toBe('es');
    expect(useI18n.getState().t.nav.dashboard).toBe('Panel');
    expect(localStorage.getItem('chronostar_locale')).toBe('es');

    useI18n.getState().setLocale('en');
    expect(useI18n.getState().locale).toBe('en');
  });
});
