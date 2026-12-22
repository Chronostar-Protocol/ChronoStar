# Frontend and backend runtime safety slice

This slice captures the assigned runtime boundaries:

- Parse `TRUST_PROXY` as a supported boolean, hop count, IP, or CIDR value and reject ambiguous strings.
- Keep Sentry breadcrumb calls behind an explicit browser check.
- Require an absolute API URL for server-rendered stats requests while preserving same-origin browser calls.
- Preserve explorer cursor state across refresh and make empty or exhausted pages explicit.

The documented boundaries prevent SSR-only failures and make pagination and proxy configuration deterministic.
