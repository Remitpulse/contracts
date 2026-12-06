# Examples

Example inputs for every command. All data is synthetic or comes from
throwaway Stellar **Testnet** accounts. Nothing here touches Mainnet.

Run the commands from the repository root after `npm ci`.

## Offline commands

These need no network access and give the same result every time.
`npm test` runs each one against these files.

| Command | Example input | Expected result |
| --- | --- | --- |
| `reconcile-file` | [`testnet-reconciliation.json`](testnet-reconciliation.json) | `liabilitiesStroops: "25000000"`, `treasuryCompared: true` |
| `reconcile-file` (no treasury balance) | [`testnet-reconciliation-no-treasury.json`](testnet-reconciliation-no-treasury.json) | `treasuryCompared: false` |
| `reconcile-file` + ledger | `testnet-reconciliation.json` and `testnet-ledger.sqlite` | adds `ledgerTotalsMatch: true` |
| `envelope` | [`testnet-envelope.xdr`](testnet-envelope.xdr) | `expiresAt: "2030-01-01T00:00:00.000Z"`, `signatures: 1` |
| `treasury:audit` | [`testnet-ledger.sql`](testnet-ledger.sql), built into `testnet-ledger.sqlite` | every mismatch counter is `0`, exit status 0 |
| `fairness:verify` | [`dice-receipt.json`](dice-receipt.json) | `Verified Dice commitment, roll and payout.` |
| `fairness:verify --sports` | [`sports-ticket.json`](sports-ticket.json), [`football-ticket.json`](football-ticket.json) | `Verified simulated sports payout arithmetic.` |

```sh
# Reconciliation summary
npm run treasury -- reconcile-file examples/testnet-reconciliation.json
npm run treasury -- reconcile-file examples/testnet-reconciliation-no-treasury.json

# Signed envelope: the second argument is the hash recorded for it
npm run treasury -- envelope examples/testnet-envelope.xdr \
  4189578da4d1184683acf65d4c4a4bd1b24d509547ac5ec8f0dc1ed5a9789250

# Ledger audit: build the SQLite snapshot from SQL, then audit it
# (pass the same file twice to try backup-versus-restore mode)
node examples/build-ledger.mjs
npm run treasury:audit -- examples/testnet-ledger.sqlite
npm run treasury:audit -- examples/testnet-ledger.sqlite examples/testnet-ledger.sqlite
npm run treasury -- reconcile-file examples/testnet-reconciliation.json examples/testnet-ledger.sqlite

# Fairness receipts: the optional second argument is a commitment saved before the wager
npm run fairness:verify -- examples/dice-receipt.json \
  66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925
npm run fairness:verify -- --sports examples/sports-ticket.json
npm run fairness:verify -- --sports examples/football-ticket.json
```

The envelope and ledger fixtures are signed with keys derived from fixed,
publicly known seeds (`0x01…`, `0x02…`, `0x03…`). They are test vectors.
Never fund or reuse those accounts.

## Live Horizon commands

`balance`, `reconcile`, `status`, `receipt` and `receipt-file` read from Stellar
Testnet Horizon. [`testnet-transfer.json`](testnet-transfer.json) records one
real Testnet payment. SDF resets Testnet from time to time, which removes old
accounts and transactions. If the commands below report `not-found`, make
fresh inputs:

```sh
node examples/create-testnet-payment.mjs > examples/testnet-transfer.json
```

The script funds two throwaway accounts with Friendbot, sends 1.0000001 XLM
from the "player" to the "treasury", writes the transfer record, and prints
the commands to try. Its secret keys are random and never written anywhere.

With the committed record (replace the values with your own after a reset):

```sh
TREASURY=GD275ARTZLOAHR5A6JOPAFI6O22K5VIE4YD6SEJFNRSTPBBIC6HPMNNY
PLAYER=GA3FUCEAQB7I2X27HVWYRXMERY73JYFPUFYMZA43FPONGN7OF2UIVUT2
HASH=14dce4555b6f2e1b212460ae883a68a24e8f15a93c33389f6c6135a2de09c717

npm run treasury -- balance "$TREASURY"
npm run treasury -- reconcile "$TREASURY" 25000000
npm run treasury -- status "$HASH"
npm run treasury -- receipt "$HASH" "$TREASURY" inbound 10000001 "$PLAYER"
npm run treasury -- receipt-file examples/testnet-transfer.json "$TREASURY"
```

`fairness:verify --football-source` also queries a live service. It needs a
football-data.org token in `FOOTBALL_DATA_TOKEN` and a ticket whose `event` is
a real match ID. `football-ticket.json` uses the placeholder match `123`, so it
only works with `--sports`.

The JSON formats are specified in [docs/receipt-schema.md](../docs/receipt-schema.md).
