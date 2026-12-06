# Stellar treasury and receipt verification toolkit

[![CI](https://github.com/Remitpulse/contracts/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Remitpulse/contracts/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node.js 24+](https://img.shields.io/badge/node-%E2%89%A524-339933)
![Network: Stellar Testnet](https://img.shields.io/badge/network-Stellar%20Testnet-7d00ff)

Command-line checks that let anyone confirm what a Stellar app says it did
with its money. Give the toolkit a treasury address, a transaction hash, an
operator export or a game receipt. It checks each claim against Horizon or
recomputes it from the record, in exact integer stroops, and exits non-zero
on any mismatch.

It is independent of any one app. Any Stellar project that keeps a native XLM
treasury, records deposits and withdrawals, or issues provably fair receipts
can use it. The input formats are plain JSON with
[published schemas](docs/receipt-schema.md).

> **No smart contracts in this repository.** Despite the repository name,
> there are no Soroban contracts here. This repository holds off-chain
> verification tooling: Stellar Classic payment checks against Horizon,
> offline transaction-envelope inspection, ledger-snapshot audits and
> fairness receipt verifiers.

## Origin

Built for [RemitPulse](https://github.com/Remitpulse/backend), a Stellar
Testnet casino and sportsbook demo, and usable on its own by any Stellar app.
RemitPulse runs only on Testnet with simulated balances. Neither it nor this
toolkit handles real funds.

**What it is not:** a wallet or a signer. It never needs a secret key, never
submits a transaction, and never writes to a ledger. Everything runs on
**Stellar Testnet** only.

## What it verifies

```mermaid
flowchart LR
    Export["Treasury address,<br/>tx hash or operator export"] --> Treasury["treasury CLI"]
    Treasury --> Horizon["Stellar Testnet Horizon"]
    Envelope["Signed envelope (XDR)"] --> Treasury
    DB["SQLite ledger snapshot<br/>(backup and restore)"] --> Audit["treasury:audit"]
    Receipt["Dice receipt or<br/>sports ticket"] --> Fairness["fairness:verify"]
    Fairness -. "optional" .-> Feed["football-data.org"]
```

| Command | Input | Checks | Network |
| --- | --- | --- | --- |
| `treasury -- balance` | Treasury G-address | Native XLM balance in exact stroops | Horizon |
| `treasury -- reconcile` | Treasury G-address and liabilities | Signed difference between treasury and liabilities | Horizon |
| `treasury -- status` | Transaction hash | `confirmed`, `failed` or `not-found`; outages are errors, never `not-found` | Horizon |
| `treasury -- receipt`, `receipt-file` | Hash or transfer record, plus treasury address | Exactly one successful native XLM payment, optionally with exact direction, amount and counterparty | Horizon |
| `treasury -- reconcile-file` | Reconciliation summary JSON, optional SQLite snapshot | `available + reserved = liabilities`, the treasury difference, and the totals against the snapshot | offline |
| `treasury -- envelope` | Signed XDR file and recorded hash | Testnet hash match, expiry and signature count | offline |
| `treasury:audit` | One SQLite snapshot, or a backup and its restore | Integrity, balance and reservation invariants, pending envelope signatures, identical restore | offline |
| `fairness:verify` | Dice receipt JSON | Commit-reveal seed check, derived roll and payout | offline |
| `fairness:verify --sports` | Sports ticket JSON | Payout arithmetic and score consistency | offline |
| `fairness:verify --football-source` | Provider football ticket JSON | The above, plus the provider's current regulation-time result | football-data.org |

Every command has a ready-made input in [`examples/`](examples/README.md).

## Quick start

Requires Node.js 24 or later.

```sh
npm ci
npm test

# Offline checks against the bundled examples
npm run treasury -- reconcile-file examples/testnet-reconciliation.json
npm run fairness:verify -- examples/dice-receipt.json
node examples/build-ledger.mjs && npm run treasury:audit -- examples/testnet-ledger.sqlite

# Live Testnet check: create a fresh payment between two throwaway accounts, then verify it
node examples/create-testnet-payment.mjs > examples/testnet-transfer.json
```

The last command prints the exact `balance`, `status` and `receipt` commands
to run against the new payment.

Results are JSON on stdout and exit status 0. Failures print a reason on
stderr and exit 1, so the commands can gate scripts and CI jobs.

## Treasury checks

### Balance and liabilities

```sh
npm run treasury -- balance <treasury G-address>
npm run treasury -- reconcile <treasury G-address> <liabilities in stroops>
```

`reconcile` reports `grossDifference`, the treasury balance minus recorded
liabilities. A negative value means the treasury holds less than it owes.

### Transfer status

```sh
npm run treasury -- status <transaction hash>
```

- `confirmed`: Horizon recorded the transaction as successful. Match its
  direction, counterparty and amount with `receipt` before settling it.
- `failed`: Horizon recorded an unsuccessful transaction. A failed deposit can
  be closed without credit, and a failed withdrawal's reserve can be returned.
- `not-found`: Horizon has no record of the hash. Leave the transfer pending
  while you check its validity window and the network. This status alone does
  not justify releasing a reserve. A Horizon outage is reported as an error,
  never as `not-found`.

### Payment receipts

```sh
npm run treasury -- receipt <hash> <treasury G-address>
npm run treasury -- receipt <hash> <treasury G-address> <inbound|outbound> <stroops> <counterparty G-address>
npm run treasury -- receipt-file <transfer-record.json> <treasury G-address>
```

The transaction must be successful and contain exactly one operation: a native
XLM payment to or from the treasury. The output gives the hash, the ledger,
the direction, the XLM amount and the exact stroops. With the expected fields
on the command line, or with a
[transfer record](docs/receipt-schema.md#transfer-record) file, the payment
must also match the direction, amount and counterparty exactly. A transaction
that Horizon has not indexed yet cannot be verified.

### Reconciliation summaries

```sh
npm run treasury -- reconcile-file <summary.json> [ledger.sqlite]
```

This recomputes liabilities and the recorded treasury difference in integer
stroops, offline. If the exporting system could not reach Horizon, the summary
carries a `null` treasury balance and the result reports
`treasuryCompared: false`. Pass a SQLite snapshot from the same cutoff to
check that its available, reserved and liability totals match the summary.
[Format](docs/receipt-schema.md#reconciliation-summary).

### Signed envelopes

```sh
npm run treasury -- envelope <envelope.xdr> <recorded transaction hash>
```

Run this on the host that holds the restricted envelope files. It checks that
the envelope hashes to the recorded Testnet transaction, and prints its
deadline and signature count. It does not submit the envelope. The signature
count alone does not prove the signatures are valid; `treasury:audit`
verifies them.

### Ledger snapshot audit

```sh
npm run treasury:audit -- <ledger.sqlite>
npm run treasury:audit -- <backup.sqlite> <restored.sqlite>
```

This opens the snapshot read-only and checks:

- SQLite integrity, and each account's balance against its deposit,
  reservation and release entries;
- that every withdrawal has exactly one reservation and at most one terminal
  outcome. A confirmation records 0 stroops, because the funds were reserved
  earlier; a failure returns exactly the reserved amount;
- that no deposit is both failed and credited, no signed envelope lacks its
  deposit, and no reservation lacks its withdrawal;
- that every pending envelope is validly signed by its transaction source and
  holds a single native XLM payment of the recorded amount, to or from the
  recorded wallet.

It prints aggregate totals and fingerprints, and exits 1 on any discrepancy.
With two paths, both audits must be identical, which proves that a restore
reproduced the backup. Compare snapshots from the same cutoff.
[Expected tables](docs/receipt-schema.md#ledger-snapshot-sqlite).

## Fairness receipts

The Dice receipts and sports tickets these commands check come from the
RemitPulse Stellar Testnet demo, where every stake and payout is a simulated
Testnet balance. Any other app that issues the
[documented formats](docs/receipt-schema.md) can be checked the same way.

### Dice (commit-reveal)

```sh
npm run fairness:verify -- <dice-receipt.json> [commitment saved before the wager]
```

The verifier checks that the revealed server seed hashes to the commitment,
derives the roll from both seeds with HMAC-SHA256, and recomputes the payout
in integer stroops. The receipt alone cannot show that the commitment was
published before the player chose a seed. To check that, pass the commitment
you saved beforehand as the second argument. The
[receipt format and roll algorithm](docs/receipt-schema.md#dice-receipt) are
specified so that any app can issue compatible receipts.

### Sports tickets

```sh
npm run fairness:verify -- --sports <ticket.json>
FOOTBALL_DATA_TOKEN=… npm run fairness:verify -- --football-source <ticket.json>
```

`--sports` recomputes the payout from the quoted odds, the stake and the
settled state. For provider football tickets it also checks that the state
agrees with the selection and the recorded score. `--football-source` also
fetches the match from football-data.org and compares the regulation-time
result. A provider correction may cause an older ticket to differ from the
current score. `CASINO_FOOTBALL_DATA_TOKEN` is still accepted as a fallback.
[Format](docs/receipt-schema.md#sports-ticket).

## Example consumer: the RemitPulse Testnet demo

The [RemitPulse demo](https://github.com/Remitpulse/backend) is one app that
uses this toolkit. It is a Testnet-only casino and sportsbook that settles
simulated balances in its own [backend ledger](https://github.com/Remitpulse/backend),
and takes native XLM deposits and withdrawals as Stellar Classic payments.
Its backend does all signing and submission. This repository only verifies
the records it produces:

- **Dice receipts.** Before wagering, expand **Pre-wager Dice proof** and
  select **Show next roll commitment**, then save the value. After the roll,
  open Activity, expand **Dice proof**, and select **Download receipt**. Run
  `fairness:verify` on the downloaded file, passing the saved commitment as
  the second argument.
- **Transfers.** Download a pending deposit or withdrawal record from the
  operator dashboard. Check it with `receipt-file` against the deployment's
  Testnet treasury address.
- **Reconciliation.** Check the dashboard's reconciliation export with
  `reconcile-file`. Run `treasury:audit` on a backend snapshot after a
  restore drill.

Nothing in the toolkit depends on RemitPulse code. Another app can use it by
emitting the [documented formats](docs/receipt-schema.md).

## Project documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): module layout, how each check
  works, and how to add a command.
- [docs/receipt-schema.md](docs/receipt-schema.md): input formats and JSON
  Schemas.
- [examples/README.md](examples/README.md): an example input and the expected
  output for every command.
- [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md),
  [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). `LICENSES/` holds third-party license texts.
