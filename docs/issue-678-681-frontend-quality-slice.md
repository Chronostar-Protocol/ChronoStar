# Frontend quality and accessibility slice

This slice records the assigned frontend quality boundaries:

- Use the active i18n locale for ledger number formatting, with a predictable default.
- Give the share overlay dialog semantics, focus entry/restoration, and Escape handling.
- Handle denied or unavailable clipboard access without losing the selectable share URL.
- Configure measurable Vitest coverage for API, transaction, and accessibility helpers.

These requirements keep the frontend usable across locales, assistive technologies, and restricted browser environments.
