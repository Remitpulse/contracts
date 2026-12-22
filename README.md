<div align="center">
  <h1>⬡ Remitpulse — Contracts</h1>
  <p><strong>Soroban smart contracts on the Stellar network</strong></p>
  <p>
    <a href="https://github.com/Remitpulse/contracts/actions"><img src="https://github.com/Remitpulse/contracts/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
    <img src="https://img.shields.io/badge/Soroban-v30-7D00FF" alt="Soroban v30">
    <img src="https://img.shields.io/badge/Rust-stable-orange" alt="Rust">
    <img src="https://img.shields.io/badge/Stellar-x402-7D00FF" alt="Stellar x402">
    <img src="https://img.shields.io/badge/network-Testnet-blue" alt="Testnet">
    <img src="https://img.shields.io/badge/license-MIT-green" alt="MIT">
  </p>
</div>

---

## Verified Testnet flow

Open the [live Remitpulse Testnet app](https://remitpulse-testnet.vercel.app/) with Freighter set to **Test Net**. The test published `stellar-fee-reference.txt`, verified the listing, registered it on Soroban with the creator’s Freighter wallet, and bought it with a separate Freighter wallet for **0.05 Testnet USDC**.

| Step | Public evidence |
|---|---|
| Paid AI verification | [Stellar Testnet transaction](https://stellar.expert/explorer/testnet/tx/aa1b1a2e0f9b4f16397bb628b0a580742df62b0aacb4dac8a7b6b3105f043dc5) |
| Freighter-signed resource registration | [Stellar Testnet transaction](https://stellar.expert/explorer/testnet/tx/b976d0cadbaa135501ad23835be680d14622b06b84feea7f71861f22efd417ef) |
| Repeat Freighter purchase after the filename fix | [Payment receipt](https://remitpulse-testnet-api.onrender.com/payments/tolisqayg7utqjylkpviyh3g/receipt) · [Stellar Testnet transaction](https://stellar.expert/explorer/testnet/tx/b58ddd10729457ec80ec1571c77e01fa84a208392c9ae4ddedfabca57acbec4f) |

The purchase settled at Testnet ledger **6370501**. The receipt identifies the resource, buyer, publisher, and amount. The browser saved the file as `stellar-fee-reference.txt`, and its bytes matched the upload. [Backend PR #99](https://github.com/Remitpulse/backend/pull/99) exposes `Content-Disposition` to the allowed frontend origins so the web app can read the original filename.

## Contracts

### `vault-registry`

The on-chain registry for Remitpulse resources. Stores creator address, price (in USDC stroops), metadata pointer (IPFS CID / content hash), tags, and listing status.

Only the registered creator can mutate their resource (`require_auth`). Ownership can be transferred. Supports paginated listing and metadata updates.

### `access-lease` ⭐

Time-limited on-chain access grants. The backend issues a `Lease` struct with a specific `expires_at` ledger sequence. Any party can verify access with a single read — no need to trust the backend.

**Functions**

| Function | Auth | Description |
|---|---|---|
| `__constructor(admin)` | — | Set admin at deploy |
| `grant_lease(resource_id, buyer, duration_ledgers)` | Admin | Issue a timed lease |
| `extend_lease(resource_id, buyer, extra_ledgers)` | Admin | Extend lease |
| `is_valid(resource_id, buyer)` | None | Check active status |
| `get_lease(resource_id, buyer)` | None | Full lease struct |
| `revoke_lease(resource_id, buyer)` | Admin | Revoke on refund / ToS |

### `subscription` ⭐

Recurring 30-day subscription plans. Publishers define plans; the backend subscribes buyers and renews each cycle. Subscribers can self-cancel with access through the period end.

**Functions**

| Function | Auth | Description |
|---|---|---|
| `__constructor(admin)` | — | Set admin at deploy |
| `create_plan(publisher, plan_id, price_per_cycle)` | Publisher | Define a plan |
| `deactivate_plan(plan_id)` | Publisher | Close plan to new subs |
| `subscribe(plan_id, subscriber)` | Admin | Start subscription |
| `renew(plan_id, subscriber)` | Admin | Add one billing cycle |
| `cancel(plan_id, subscriber)` | Subscriber | Self-cancel |
| `is_active(plan_id, subscriber)` | None | Check active status |
| `get_subscription(plan_id, subscriber)` | None | Full sub struct |

---

## Quick start

```bash
# Prerequisites
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
rustup target add wasm32v1-none
cargo install --locked stellar-cli@30.0.1

# Clone
git clone https://github.com/Remitpulse/contracts
cd contracts

# Run tests
cargo test --workspace

# Build WASM
stellar contract build --locked
# Output: target/wasm32v1-none/release/*.wasm
```

## Deploy to Stellar Testnet

Use the **Testnet Deploy** GitHub Actions workflow after the deployment changes
are reviewed and merged to `main` and CI passes. Add two dedicated Stellar
Testnet signing keys to the repository through the hidden prompts:

```bash
gh secret set DEPLOYER_SECRET --repo Remitpulse/contracts
gh secret set BACKEND_SECRET --repo Remitpulse/contracts
```

The workflow derives the public accounts, funds missing accounts with Testnet
Friendbot, and deploys the three contracts. Access lease and subscription set
the backend admin in their constructors. The run summary and
`testnet-contract-ids` artifact contain the public contract IDs.

```bash
gh workflow run testnet-deploy.yml --repo Remitpulse/contracts --ref main
```

Pull requests to `main` run contract tests, Clippy, and a WASM build. Deployment
is a separate manual workflow on `main`.

### Current Testnet contracts

| Contract | ID |
|---|---|
| vault-registry | `CCWGENZYX6JDEUJJX4VBQCLLC2BRJO4MNXDQ7H6VNONCKHSUVP3R2PMV` |
| access-lease | `CBJLTC6CO67ONAREIC7L7NRUEG4FFJ5X7F6JP226X2FFDEZDC6VFRXU4` |
| subscription | `CCQXGNXDECJJ7PRLNFAAFDXBBWKMGN6C35W2WI7UZW4UZXH7FL2KT7RV` |

## Architecture

```
Stellar Ledger
│
├── vault-registry     (C_REGISTRY_ID)
│   └── Resource { id, creator, price, metadata, tags, listed }
│
├── access-lease       (C_LEASE_ID)
│   └── Lease { resource_id, buyer, granted_at, expires_at }
│
└── subscription       (C_SUB_ID)
    ├── Plan { plan_id, publisher, price_per_cycle, active }
    └── Subscription { plan_id, subscriber, period_end, renewals }
```

## Storage TTLs

All persistent entries are bumped **90 days** on every write — actively managed resources are never archived by the ledger's state expiry mechanism.

## Security

- Every mutating call is gated by `require_auth()` on the appropriate authority.
- The `admin` role is held by the backend's platform wallet — **not** a user wallet.
- `is_valid` and `is_active` are fully permissionless — any frontend or smart contract can verify access without relying on Remitpulse's API.

## Mainnet

The Mainnet workflow spends real XLM. Complete an independent review of the contracts and payment integration before approving the release commit. The deployed contracts have no in-place upgrade entry point.

In **Settings → Environments → mainnet**, configure a reviewer and add `MAINNET_DEPLOYER_SECRET` and `MAINNET_RPC_URL` as environment secrets. Add `MAINNET_BACKEND_PUBLIC` and `MAINNET_APPROVED_COMMIT` as environment variables. The approved commit must be the full SHA of the release reviewed for deployment.

Use separate Mainnet wallets, database, backend, and frontend. Set the backend to `STELLAR_NETWORK=mainnet`, `NETWORK=stellar:pubnet`, a Mainnet RPC and facilitator, and the new registry ID and USDC configuration. Set the separate frontend to `VITE_STELLAR_NETWORK=mainnet` and point it at the Mainnet backend. Keep credentialed RPC URLs and secrets on the server.

## Repo siblings

| Repo | Description |
|---|---|
| [Remitpulse-frontend](https://github.com/Remitpulse/frontend) | React UI |
| [Remitpulse-backend](https://github.com/Remitpulse/backend) | Express API |
| [Remitpulse-deploy](https://github.com/Remitpulse/deploy) | Deployment runbook and scripts |

## Dependency advisories

`osv-scanner.toml` lists seven accepted advisories. Each expires on 2027-03-21.

## Attribution and license

This repository builds on [AtriumMind’s contracts](https://github.com/AtriumMind/AtriumMind-contracts). The [Remitpulse import commit](https://github.com/Remitpulse/contracts/commit/fa3fdbfcc759d964a5afa604518dd6ec6d38e835) records the source replacement and rename. Later Remitpulse work includes the manual Testnet deployment workflow, published contract IDs, and evidence of the Vault Registry registration in the live app.

This repository is distributed under the [MIT License](./LICENSE), which includes the AtriumMind and Remitpulse copyright notices.
# Remitpulse Contracts — deployed on Stellar testnet
