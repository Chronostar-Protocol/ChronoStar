---
title: Frontend Deployment & Configuration
description: All public environment variables, local development setup, Vercel deployment, and self-hosted build steps for the ChronoStar Next.js frontend.
---

## Public configuration variables

All variables must be prefixed with `NEXT_PUBLIC_` to be available in the browser bundle. Set them in `.env.local` for local development or in your hosting provider's environment settings for production.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `NEXT_PUBLIC_VAULT_CONTRACT_ID` | **Yes** | _(empty)_ | Soroban contract ID for ScheduleVault |
| `NEXT_PUBLIC_STREAM_CONTRACT_ID` | **Yes** | _(empty)_ | Soroban contract ID for RecurringStream |
| `NEXT_PUBLIC_DCA_CONTRACT_ID` | **Yes** | _(empty)_ | Soroban contract ID for DCAPolicy |
| `NEXT_PUBLIC_STELLAR_RPC_URL` | No | `https://soroban-testnet.stellar.org` | Soroban RPC endpoint |
| `NEXT_PUBLIC_ENVIRONMENT` | No | `testnet` | `testnet` or `mainnet`; drives network passphrase selection |
| `NEXT_PUBLIC_NETWORK_PASSPHRASE` | No | _(derived from ENVIRONMENT)_ | Override network passphrase directly |
| `NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE` | No | _(derived from ENVIRONMENT)_ | Alias for NETWORK_PASSPHRASE |
| `NEXT_PUBLIC_STELLAR_EXPLORER` | No | `https://stellar.expert/explorer/testnet` | Base URL for transaction explorer links |

Configuration validation runs at module load time in `frontend/src/lib/config.ts`. If `NEXT_PUBLIC_VAULT_CONTRACT_ID`, `NEXT_PUBLIC_STREAM_CONTRACT_ID`, or `NEXT_PUBLIC_DCA_CONTRACT_ID` are empty, the app boots but all contract calls fail with a clear error.

---

## Network passphrase resolution

The passphrase is resolved in this order:

1. `NEXT_PUBLIC_NETWORK_PASSPHRASE` (explicit override)
2. `NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE` (alias)
3. Derived from `NEXT_PUBLIC_ENVIRONMENT`:
   - `mainnet` / `production` → `"Public Global Stellar Network ; September 2015"`
   - anything else → `"Test SDF Network ; September 2015"` (testnet default)

---

## Local development

```bash
cd frontend
cp .env.example .env.local   # copy the example if present
# Fill in contract IDs for testnet:
# NEXT_PUBLIC_VAULT_CONTRACT_ID=C...
# NEXT_PUBLIC_STREAM_CONTRACT_ID=C...
# NEXT_PUBLIC_DCA_CONTRACT_ID=C...

npm install
npm run dev
# App available at http://localhost:3000
```

Freighter browser extension must be installed and connected to Testnet to interact with contracts.

---

## Vercel deployment

1. Import the `frontend/` subdirectory as the Vercel project root (set **Root Directory** to `frontend`).
2. Add the required environment variables in the Vercel project → Settings → Environment Variables.
3. Set `NEXT_PUBLIC_ENVIRONMENT=mainnet` for production deployments.
4. Deploy; Vercel runs `next build` automatically.

### Verification

After deploy, open the browser console and run:

```js
// Should print the config object with non-empty contract IDs
fetch('/api/health').then(r => r.json()).then(console.log)
```

Or navigate to `/dashboard` — if contract IDs are missing the error banner shows immediately.

---

## Self-hosted (Docker / VPS)

```bash
cd frontend
npm ci
npm run build      # produces .next/
npm run start      # listens on PORT (default 3000)
```

For a split API deployment (frontend and keeper on separate hosts) the frontend talks to the Soroban RPC directly via `NEXT_PUBLIC_STELLAR_RPC_URL`; no backend proxy is needed. The Next.js app routes are static-rendered or edge-streamed — no server action calls a local keeper.

### Same-origin vs split deployment

| Mode | Description |
|------|-------------|
| **Same-origin** | Frontend and RPC endpoint served from the same domain. Set `NEXT_PUBLIC_STELLAR_RPC_URL` to the local RPC proxy path. |
| **Split** | Frontend on CDN/Vercel, RPC on a dedicated node. Use the full RPC URL and configure CORS on the RPC host. |

---

## Post-deployment checks

- [ ] `/dashboard` loads without console errors
- [ ] Freighter connects and shows the correct network (Testnet or Mainnet)
- [ ] Creating a vault, stream, or DCA schedules a transaction (even if rejected — the wallet dialog should open)
- [ ] Transaction explorer links point to the correct network (`NEXT_PUBLIC_STELLAR_EXPLORER`)

---

## Related references

- [Quickstart](/getting-started/quickstart/)
- [Mainnet Deployment](/contracts/mainnet-deployment/) — contract deployment before wiring frontend
- [Keeper Self-Hosting](/keeper/self-hosting/) — wiring the keeper alongside the frontend
