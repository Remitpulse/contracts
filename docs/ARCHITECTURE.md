# Architecture

The toolkit is a set of small Node.js command-line checks. Each one reads a
public Stellar record or a local file and answers one question: does this
match what was recorded? Nothing here holds secret keys, signs or submits
transactions, or writes to a ledger.

## Design rules

- **Read-only.** Commands only read from Horizon, football-data.org, JSON
  files and SQLite snapshots. SQLite files are opened with `readOnly: true`
  inside a single transaction.
- **Exact amounts.** Every amount is integer stroops handled as a string or
  `BigInt`. XLM decimals are converted with string arithmetic
  (`treasury/native.mjs` → `stroops()`), never through `Number`.
- **Testnet only.** The Horizon URL and the network passphrase are constants.
  Records whose `network` is not `stellar-testnet` are rejected.
- **Validate before network.** Addresses, hashes and amounts are checked
  locally before any request goes out.
- **Fail loudly.** Each command prints JSON or a confirmation line on stdout
  and exits 0. On any failure it prints the reason on stderr and exits 1, so
  scripts and CI can depend on the exit status.

## Module layout

```text
treasury/                     Stellar treasury checks
  cli.mjs                     executable: creates the Horizon client, prints JSON, sets exit code
  commands.mjs                runTreasury(args, { connect }): argument parsing and dispatch
  native.mjs                  address/hash validation, XLM → stroops, payment filtering, receipt matching
  status.mjs                  lookupTransfer(): confirmed / failed / not-found from Horizon
  envelope.mjs                inspectEnvelope(), matchesPaymentEnvelope(): offline XDR checks
  reconciliation.mjs          verifyReconciliation(), compareLedgerSummary(): summary arithmetic
  ledger-audit.mjs            auditLedger(): SQLite snapshot invariants and fingerprints
  audit.mjs                   runAudit(args): single-snapshot and backup-versus-restore modes
  audit-cli.mjs               executable for treasury:audit
fairness/                     receipt verifiers
  cli.mjs                     executable: reads FOOTBALL_DATA_TOKEN, prints the result
  verify.mjs                  runFairness(args, { token, fetcher }): argument parsing and dispatch
  dice.mjs                    verifyDiceReceipt(): commit-reveal roll and payout
  sports.mjs                  verifySportsPayout(): odds arithmetic and score consistency
  football-source.mjs         verifyFootballSource(): compares a ticket with the provider's result
docs/                         this file, input formats, JSON Schemas
examples/                     an example input for every command, plus fixture builders
test/                         cross-module tests: CLI subprocesses, schema conformance
```

Each module has a `*.test.mjs` file next to it.

Every command has three layers:

```mermaid
flowchart LR
    CLI["cli.mjs<br/>process I/O only"] --> Run["commands.mjs / audit.mjs / verify.mjs<br/>parse args, read files, dispatch"]
    Run --> Checks["native, status, envelope,<br/>reconciliation, ledger-audit,<br/>dice, sports, football-source<br/>pure checks"]
    Run -. "connect()" .-> Horizon["Horizon (Testnet)"]
    Checks -. "fetcher" .-> Provider["football-data.org"]
    Checks --> SQLite["SQLite snapshot<br/>(read-only)"]
```

1. **Executable** (`cli.mjs`, `audit-cli.mjs`): turns the result into stdout,
   stderr and an exit code. It is the only layer that touches `process`.
2. **Runner** (`runTreasury`, `runAudit`, `runFairness`): validates arguments,
   reads files, and returns a result or throws. Network clients are injected
   (`connect` for Horizon, `fetcher` for football-data.org), so tests replace
   them with in-memory doubles.
3. **Checks**: small exported functions with no I/O, apart from the ledger
   audit reading SQLite and the football provider call.

## How each check works

### `treasury -- balance <G-address>` and `reconcile <G-address> <liabilities>`

Loads the account from Horizon and finds its `native` balance entry. The
decimal XLM string is converted to stroops exactly. `reconcile` also takes the
recorded liabilities in stroops and reports
`grossDifference = treasury − liabilities`, which may be negative.

### `treasury -- status <hash>`

`lookupTransfer` fetches the transaction:

- `confirmed` or `failed`, from Horizon's `successful` flag. The response must
  echo the same hash and a positive ledger number.
- `not-found` only on HTTP 404.

Any other error, such as a timeout or a 5xx response, is re-thrown rather than
reported as `not-found`. An outage must never look like a missing transfer,
because operators release reserves based on this status.

### `treasury -- receipt <hash> <treasury> [direction stroops counterparty]` and `receipt-file`

Fetches the transaction and up to 100 of its operations. It passes only if:

- the transaction succeeded,
- it has exactly one operation,
- that operation is a native payment to or from the treasury that is not a
  self-payment (`nativePayments`).

With the three optional fields, or with a transfer record file,
`assertReceiptMatches` also requires the exact direction, stroops and
counterparty.

### `treasury -- reconcile-file <summary.json> [ledger.sqlite]`

`verifyReconciliation` checks two equations in `BigInt`:
`available + reserved = liabilities`, and
`treasury − liabilities = grossDifference`. A `null` treasury balance is
accepted only together with a `null` difference. When a snapshot is given,
`compareLedgerSummary` requires the three totals, and any exported
`ledgerChecks` counts, to equal those from `auditLedger` on that snapshot.

### `treasury -- envelope <file.xdr> <recorded hash>`

Parses the XDR with the Testnet passphrase. It accepts only an ordinary
transaction (fee-bump envelopes are rejected) whose hash equals the recorded
hash, so a Mainnet-signed or edited envelope is caught. It reports the expiry
from the `maxTime` time bound and the number of signatures. Signatures are
counted, not verified; the audit below verifies them.

### `treasury:audit <ledger.sqlite> [restored.sqlite]`

`auditLedger` runs `PRAGMA integrity_check`, then counts violations of these
invariants. Any non-zero count makes the command exit 1.

| Counter | Invariant |
| --- | --- |
| `balanceMismatches` | Each player's `testnet` balance equals the sum of their deposit, reservation and release entries. No entries belong to unknown players. |
| `reservationMismatches` | Every withdrawal has exactly one `Withdrawal reserved` entry for the same player and minus the same amount. No reservation lacks its withdrawal. (`pendingReservationMismatches` counts the subset for pending withdrawals.) |
| `withdrawalOutcomeMismatches` | Every closed withdrawal has exactly one outcome entry: confirmed with amount 0, or released with the full reserved amount. No outcome refers to a pending or unknown withdrawal. |
| `depositCreditMismatches` | Every credited deposit has exactly one `Testnet deposit` entry for the same player and amount. No credit entry lacks a credited deposit. |
| `pendingWithoutPlayer` | Every pending deposit and withdrawal belongs to an existing player. |
| `signedWithoutDeposit` | Every signed deposit envelope has its deposit record. |
| `failedDepositMismatches` | Every failed deposit has a deposit record and a signed envelope, and was never credited. |
| `invalidPendingEnvelopes` | Every pending envelope (`matchesPaymentEnvelope`) hashes to its recorded hash, carries a valid signature from the transaction source, and holds exactly one native payment of the recorded amount. For a deposit the payment source is the player's wallet; for a withdrawal the destination is. |

The audit also returns the available, reserved and liability totals, plus two
SHA-256 fingerprints: one over per-player balances, and one over the pending
transfers including their envelopes. With two paths, both snapshots are
audited and the full results must be identical. This proves a restore
reproduced the backup.

### `fairness:verify <receipt.json> [commitment]`

`verifyDiceReceipt` validates the field formats and checks that
`SHA-256(serverSeed) = commitment`. It then derives the roll with
HMAC-SHA256 and rejection sampling, and recomputes the payout in `BigInt`.
The optional second argument must equal the receipt's commitment. The
algorithm is specified in [receipt-schema.md](receipt-schema.md#dice-receipt).

### `fairness:verify --sports <ticket.json>` and `--football-source`

`verifySportsPayout` recomputes the payout for the settled state:

- Won: `floor(stake × price / 100)`
- Void: equal to the stake
- Lost: `0`

For `football-data:` events it also checks that `state` agrees with
`selection` and the stated regulation-time score. `--football-source` then
calls `verifyFootballSource`. That function fetches the match from the
provider with a 6-second timeout and redirects refused, requires the same
match ID, and compares the regulation-time score (or, for void tickets, the
match status).

## Adding a command

Taking a new `treasury -- trustlines <G-address>` command as an example:

1. **Write the check** as an exported function in the module it belongs to,
   or in a new module under `treasury/` or `fairness/`. Keep it free of
   `process` and `console`. Take network clients as parameters. Throw an
   `Error` with a message that tells the operator what to fix.
2. **Wire it into the runner.** Add a `case` to the `switch` in
   `treasury/commands.mjs` (or a branch in `fairness/verify.mjs`). Validate
   arguments before calling `connect()`, and add the command to `usage`. The
   `cli.mjs` wrappers need no change.
3. **A new tool family** (a third top-level directory, say) gets its own
   `run…(args, deps)` runner, a thin `cli.mjs` copied from an existing one,
   and an `npm run` script in `package.json`. Add its test glob to the
   `test` and `test:coverage` scripts.
4. **Test it.** For Horizon commands, extend `fakeHorizon` in
   `treasury/commands.test.mjs` with the SDK calls you use. Cover the passing
   case, every rejection, and that invalid arguments make no Horizon call.
   `npm run test:coverage` fails below 100% line and function coverage.
5. **Add an example input** under `examples/`, list it in
   `examples/README.md`, and add a `test/cli.test.mjs` case if it runs
   offline.
6. **Document new input formats** in `docs/receipt-schema.md`, with a JSON
   Schema in `docs/schemas/` and a case in `test/schemas.test.mjs`.
7. **Add a row** to the command table in the README.

## Testing

| Command | What it runs |
| --- | --- |
| `npm test` | All unit and CLI tests, fully offline. Horizon and football-data.org are replaced by in-memory doubles. |
| `npm run test:coverage` | The same tests, failing below 100% line and function coverage (99% branches) of `treasury/` and `fairness/`. CI runs this. |
| `npm run lint` | ESLint with the recommended rules (`eslint.config.mjs`). |

The ledger audit tests build SQLite files in a temporary directory. The
envelope and ledger fixtures are signed with fixed throwaway Testnet seeds,
so they are reproducible.
