# ChronoStar

![ChronoStar](docs/assets/chronostar-logo-lockup.svg)

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Test Contracts](https://github.com/Chronostar-Protocol/ChronoStar/actions/workflows/test-contracts.yml/badge.svg)](https://github.com/Chronostar-Protocol/ChronoStar/actions/workflows/test-contracts.yml)
[![Test Keeper](https://github.com/Chronostar-Protocol/ChronoStar/actions/workflows/test-keeper.yml/badge.svg)](https://github.com/Chronostar-Protocol/ChronoStar/actions/workflows/test-keeper.yml)
[![Deploy Docs](https://github.com/Chronostar-Protocol/ChronoStar/actions/workflows/deploy-docs.yml/badge.svg)](https://github.com/Chronostar-Protocol/ChronoStar/actions/workflows/deploy-docs.yml)

Time-based payment primitives for the Stellar ecosystem: time-locked vaults, recurring payment streams, and on-chain DCA policies.

## Deployed Contracts (Testnet)

| Contract         | Address                                                    |
| ---------------- | ---------------------------------------------------------- |
| Schedule Vault   | `CAAD4GP5VBJTL3AWKJCQSIMZ4ZDSOTDN6AAUQONOSI6QYGLFYYSHEP3T` |
| Recurring Stream | `CDFKO7H2VAPXZFQN6OF5KSJQXG7CO2JAGV5ZPQTQSYMT4Y6QLFG7A2FG` |
| DCA Policy       | `CDFOXEG73Y47FWTVOT7I34RECW32LX6Y7H5VYU6NXWHFQ4BK52ELB7EM` |

## Deployed Services

| Service       | URL                                                   |
| ------------- | ----------------------------------------------------- | 
| Frontend      | https://chrono-star.vercel.app                        |
| Backend API   | https://chronostar-backend-s905.onrender.com          |
| Documentation | https://chronostar-protocol.github.io/ChronoStar      |
| Keeper Bot    | Private service (monitored via internal health check) |

## Architecture

```
┌──────────┐     ┌──────────┐     ┌──────────┐
│  User    │────▶│ Frontend │────▶│  Backend │
│ (Freighter)│   │ (Vercel) │     │ (Render) │
└──────────┘     └──────────┘     └────┬─────┘  
                                       │
                              ┌────────▼────────┐
                              │  Soroban RPC     │
                              │ (Stellar Testnet)│
                              └────────┬─────────┘
                                       │
                    ┌──────────────────┼──────────────────┐
                    ▼                  ▼                  ▼
             ┌──────────┐     ┌──────────┐     ┌──────────┐
             │Schedule   │     │Recurring │     │   DCA    │
             │Vault      │     │Stream    │     │ Policy   │
             └──────────┘     └──────────┘     └──────────┘
                                       │
                              ┌────────▼────────┐
                              │  Keeper Bot     │
                              │  (optional)     │
                              └─────────────────┘
```

## Getting Started

### Prerequisites

- Node.js
- Rust with the `wasm32-unknown-unknown` target
- Soroban CLI (`stellar` or `soroban`)

Supported versions are listed in the [Version Compatibility Matrix](./docs/src/content/docs/getting-started/version-compatibility.md). The authoritative contributor setup list is in [CONTRIBUTING.md](./CONTRIBUTING.md).

### Local Development

```bash
# Install contract dependencies
cd contract
cargo build --target wasm32-unknown-unknown --release

# Run contract tests
cargo test

# Backend
cd backend
cp .env.example .env            # fill in at least one contract ID for /healthz
npm install
npm run dev

# Frontend
cd frontend
cp .env.local.example .env.local   # fill in addresses
npm install
npm run dev

# Keeper (optional)
cd keeper
cp .env.example .env                # fill in secret + addresses
npm install
npm start
```

Run `npm test` in `backend`, `frontend`, and `keeper`; root `npm run format:check` verifies Prettier formatting.
### Contract Specs & Frontend Transactions

Regenerate `contract/*/spec.json` from compiled WASM with `scripts/generate-contract-specs.sh`, and keep `frontend/src/lib/contracts.ts` entrypoints, argument order, and spec-backed Vitest tests in sync. Detail-page Cancel/Claim actions submit one transaction and surface pending, success, and error states through `TxToast`.

## Running the Keeper

The keeper bot watches for vaults, streams, and DCA policies that become due for execution on-chain, then submits the transactions. To run it locally:

```bash
cd keeper
cp .env.example .env
# Edit .env with KEEPER_SECRET (Stellar testnet secret key)
npm install
npm start
```

The keeper and backend services can be deployed on Render using the root blueprint [`render.yaml`](./render.yaml) (`chronostar-backend` web service and `chronostar-keeper` background worker).

## API

Base URL: `https://chronostar-backend-s905.onrender.com`

A machine-readable OpenAPI 3.0.3 specification lives at [`backend/openapi.yaml`](./backend/openapi.yaml) and is served at `GET /api/openapi.json`. The full REST reference is in the [documentation site](https://chronostar-protocol.github.io/ChronoStar/api/reference/).

| Endpoint                      | Description                                         |
| ----------------------------- | --------------------------------------------------- |
| `GET /healthz`                | Configuration readiness: 200 if valid, otherwise 503 |
| `GET /api/openapi.json`       | OpenAPI 3.0.3 specification                         |
| `GET /api/stream`             | Server-Sent Events stream for live schedule updates |
| `GET /api/stats`              | Aggregated stats across all contracts               |
| `GET /api/events`             | Upcoming executable events                          |
| `GET /api/schedules/:address` | Vaults for a Stellar address                        |
| `GET /api/streams/:address`   | Streams for a Stellar address                       |
| `GET /api/dca/:address`       | DCA policies for a Stellar address                  |

## Tech Stack

- **Contracts:** Soroban (Rust) on Stellar Testnet
- **Backend:** Node.js, Express, @stellar/stellar-sdk v13
- **Frontend:** Next.js 14, TypeScript, Tailwind CSS, Freighter Wallet
- **Keeper:** Node.js worker with exponential backoff retry
- **Docs:** Astro Starlight, hosted on GitHub Pages
- **Infra:** Render (backend), Vercel (frontend), GitHub Pages (docs)

## Project Structure

```
chronostar/
├── contract/              # Soroban smart contracts
│   ├── schedule-vault/    # Time-locked token vault
│   ├── recurring-stream/  # Continuous payment streams
│   ├── dca-policy/        # Dollar-cost averaging
│   └── DEPLOY.md          # Contract deployment guide
├── backend/               # REST API (Express)
├── frontend/              # Web UI (Next.js)
├── keeper/                # Automated execution bot
├── docs/                  # Documentation site (Starlight)
└── .github/workflows/     # CI/CD pipelines
```

## Contributing

New to the project? Start with a [`good-first-issue`](https://github.com/Chronostar-Protocol/ChronoStar/labels/good-first-issue) — see [CONTRIBUTING.md](./CONTRIBUTING.md) and our [Good-First-Issue Onboarding Curriculum](./docs/src/content/docs/getting-started/onboarding-curriculum.md) for setup checklists, conventions, curated starter tasks, and the review process. Everyone participating is expected to follow the [Code of Conduct](./CODE_OF_CONDUCT.md). Release history lives in [CHANGELOG.md](./CHANGELOG.md) and upcoming milestones in [ROADMAP.md](./ROADMAP.md).

## License


MIT — see [LICENSE](./LICENSE)

## Security

Please report suspected vulnerabilities privately through the [ChronoStar security policy](SECURITY.md) rather than opening a public issue.
