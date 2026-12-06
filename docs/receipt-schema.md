# Receipt and input formats

Every file the toolkit reads is plain JSON (or SQLite, for the ledger audit)
with no dependency on a particular application. Any Stellar app that writes
these formats can have its records checked by this toolkit.

Machine-readable [JSON Schema (2020-12)](https://json-schema.org/draft/2020-12/schema)
files live in [`docs/schemas/`](schemas/). `test/schemas.test.mjs` checks that
every example matches its schema, and that the schemas and the verifiers
reject the same malformed inputs.

| Format | Schema | Example | Command |
| --- | --- | --- | --- |
| Dice receipt | [`dice-receipt.schema.json`](schemas/dice-receipt.schema.json) | [`dice-receipt.json`](../examples/dice-receipt.json) | `fairness:verify` |
| Sports ticket | [`sports-ticket.schema.json`](schemas/sports-ticket.schema.json) | [`sports-ticket.json`](../examples/sports-ticket.json), [`football-ticket.json`](../examples/football-ticket.json) | `fairness:verify --sports`, `--football-source` |
| Transfer record | [`transfer-record.schema.json`](schemas/transfer-record.schema.json) | [`testnet-transfer.json`](../examples/testnet-transfer.json) | `treasury -- receipt-file` |
| Reconciliation summary | [`reconciliation-summary.schema.json`](schemas/reconciliation-summary.schema.json) | [`testnet-reconciliation.json`](../examples/testnet-reconciliation.json) | `treasury -- reconcile-file` |
| Ledger snapshot | [below](#ledger-snapshot-sqlite) | [`testnet-ledger.sql`](../examples/testnet-ledger.sql) | `treasury:audit`, `reconcile-file … ledger.sqlite` |

## Conventions

- **Amounts are integer stroops in decimal strings** (1 XLM = 10,000,000
  stroops), with no sign, no leading zeros and no fraction. Strings keep values
  above 2^53 exact. The verifiers do all arithmetic with `BigInt`, and every
  division rounds down.
- **Hashes and seeds are lowercase hex.** The verifiers reject uppercase.
- **Unknown fields are ignored.** You can add your own metadata, such as a round
  ID or a user reference, without breaking verification.
- **Testnet only.** Records that carry a `network` field must say
  `"stellar-testnet"`.

## Dice receipt

Dice receipts come from the RemitPulse Stellar Testnet casino demo. Stakes and
payouts are simulated Testnet balances. Other apps can issue the same format.

A commit-reveal round. The operator publishes `commitment` before the player
picks `clientSeed`, and reveals `serverSeed` afterwards. Anyone holding the
receipt can recompute the roll and the payout.

| Field | Type | Rule |
| --- | --- | --- |
| `version` | integer | `1` |
| `commitment` | hex string (64) | `SHA-256(bytes(serverSeed))` |
| `serverSeed` | hex string (64) | 32 random bytes, revealed after the round |
| `clientSeed` | hex string (64) | 32 bytes chosen by the player |
| `target` | integer 2–98 | the player wins when `roll < target × 100` |
| `stake` | stroop string | 1 to 1,000,000,000 (100 XLM) |
| `roll` | integer 0–9999 | derived as below |
| `payout` | stroop string | `floor(stake × 99 / target)` for a win, else `"0"` |

### Deriving the roll

```text
key = the 32 bytes decoded from serverSeed
for counter = 0, 1, 2, …:
    mac  = HMAC-SHA256(key, "remitpulse:dice:v1:" + clientSeed + ":" + counter)
    draw = first 4 bytes of mac as an unsigned big-endian integer
    if draw >= 4294960000: continue        # rejection sampling keeps draw % 10000 uniform
    roll = draw % 10000
    stop
```

`clientSeed` goes into the message as its 64-character hex text, and `counter`
as a decimal number. The string `remitpulse:dice:v1` is a protocol domain
separator, not branding. A producer must use it exactly, or this verifier will
reject its receipts.

The 1% house edge comes from the `99` in the payout. A fair-odds payout would
be `stake × 100 / target`.

### Producing a compatible receipt (Node.js)

```js
import { createHash, createHmac, randomBytes } from 'node:crypto'

const serverSeed = randomBytes(32)
const commitment = createHash('sha256').update(serverSeed).digest('hex') // publish before the wager

function roll(serverSeed, clientSeed) {
  for (let counter = 0; ; counter++) {
    const draw = createHmac('sha256', serverSeed)
      .update(`remitpulse:dice:v1:${clientSeed}:${counter}`)
      .digest().readUInt32BE(0)
    if (draw < 4_294_960_000) return draw % 10_000
  }
}

// After the player submits clientSeed (64 hex characters), stake and target:
const result = roll(serverSeed, clientSeed)
const payout = result < target * 100 ? (BigInt(stake) * 99n) / BigInt(target) : 0n
const receipt = {
  version: 1, commitment, serverSeed: serverSeed.toString('hex'), clientSeed,
  target, stake, roll: result, payout: payout.toString(),
}
```

### What the check proves

`npm run fairness:verify -- receipt.json` proves that the roll and payout follow
from the two seeds, and that `serverSeed` matches `commitment`. It cannot prove
the commitment existed before the client seed was chosen. To check that, the
player saves the commitment beforehand and passes it as the second argument:

```sh
npm run fairness:verify -- receipt.json <commitment saved before the wager>
```

## Sports ticket

Sports tickets come from the RemitPulse Stellar Testnet sportsbook demo, with
simulated Testnet stakes and payouts. Other apps can issue the same format.

A settled fixed-odds ticket. The verifier recomputes the payout from the
odds, the stake and the settled state.

| Field | Type | Rule |
| --- | --- | --- |
| `state` | `"Won"`, `"Lost"` or `"Void"` | other states (for example open tickets) are rejected |
| `price` | integer ≥ 100 | decimal odds × 100, so `235` means 2.35 |
| `stake` | stroop string | 1 to 1,000,000,000 |
| `payout` | stroop string | Won: `floor(stake × price / 100)`. Void: equal to `stake`. Lost: `"0"` |
| `event` | string, optional | free-form, except that the `football-data:` prefix marks a provider ticket |

### Provider football tickets

When `event` is `football-data:<match id>`, the ticket also states the result
it was settled on, so the selection and the score can be checked against each
other:

| Field | Type | Rule |
| --- | --- | --- |
| `event` | string | `football-data:` followed by the football-data.org match ID (1–15 digits) |
| `selection` | `0`, `1` or `2` | home win, draw or away win |
| `score` | string | regulation-time score as `home–away` with an EN DASH (U+2013), for example `"2–1"`. Void tickets use `"CANCELLED"` or `"AWARDED"` |

`--sports` checks that `state` agrees with `selection` and `score`.
`--football-source` also fetches the match from football-data.org and checks
it is `FINISHED` with the same regulation-time score, or that a void ticket's
`score` equals the provider's match status. Set `FOOTBALL_DATA_TOKEN` to an API
token before running it. The provider can correct results after the fact, so
an older ticket may stop matching.

## Transfer record

An expected native XLM payment that the operator has recorded.
`receipt-file <record> <treasury G-address>` passes only when Horizon shows a
successful transaction with exactly one operation, and that operation is a
native payment between the treasury and `counterparty` for exactly `stroops`,
in the stated `direction`.

| Field | Type | Rule |
| --- | --- | --- |
| `network` | string | `"stellar-testnet"` |
| `hash` | hex string (64) | transaction hash |
| `direction` | `"inbound"` or `"outbound"` | inbound means `counterparty` paid the treasury |
| `stroops` | stroop string | positive, at most 9,223,372,036,854,775,807 |
| `counterparty` | G-address | the player's or customer's account |

The treasury address is passed on the command line instead of in the file, so
a record cannot vouch for itself.

## Reconciliation summary

Liability totals at one cutoff, as an operator dashboard might export them.

| Field | Type | Rule |
| --- | --- | --- |
| `network` | string | `"stellar-testnet"` |
| `availableStroops` | stroop string | spendable account balances |
| `reservedStroops` | stroop string | held for pending withdrawals |
| `liabilitiesStroops` | stroop string | must equal `availableStroops + reservedStroops` |
| `treasuryStroops` | stroop string or `null` | treasury native balance; `null` if Horizon was unavailable |
| `grossDifferenceStroops` | signed integer string or `null` | `treasuryStroops − liabilitiesStroops`; `null` exactly when `treasuryStroops` is `null` |
| `ledgerChecks` | object, optional | discrepancy counts, compared with the audit when a snapshot is given |

`ledgerChecks` holds `mismatchedPlayers` and `missingPlayers` (both required;
their sum is compared with the audit's `balanceMismatches`), plus optional
`reservationMismatches` and `depositCreditMismatches`.

## Ledger snapshot (SQLite)

`treasury:audit` opens the database read-only, in a single transaction. It
expects the tables below. Extra tables and columns are ignored.
`failed_deposit` is optional, so snapshots from before it existed can still be
audited. Amounts are integer stroops: `INTEGER` for balances and entries, and
`TEXT` for transfer amounts.

```sql
CREATE TABLE player         (id TEXT PRIMARY KEY, testnet INTEGER, wallet TEXT);
CREATE TABLE entry          (player TEXT, kind TEXT, amount INTEGER, detail TEXT);
CREATE TABLE deposit        (hash TEXT, player TEXT, credited INTEGER, amount TEXT, wallet TEXT);
CREATE TABLE signed_deposit (hash TEXT, xdr TEXT);
CREATE TABLE withdrawal     (hash TEXT, player TEXT, pending INTEGER, amount TEXT, xdr TEXT);
CREATE TABLE failed_deposit (hash TEXT);  -- optional
```

`entry.kind` values that the audit reads, with `detail` holding the
transaction hash:

| `kind` | `amount` |
| --- | --- |
| `Testnet deposit` | + the credited deposit |
| `Withdrawal reserved` | − the withdrawal amount |
| `Testnet withdrawal confirmed` | `0`, because the funds were reserved earlier |
| `Failed Testnet withdrawal released` | + the reserved amount, returned |

Other kinds (for example in-app grants) are ignored when balances are
reconciled. [`docs/ARCHITECTURE.md`](ARCHITECTURE.md#treasuryaudit-ledgersqlite-restoredsqlite) lists
the invariants the audit checks.
