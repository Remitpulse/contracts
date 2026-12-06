# Contributing to the Stellar treasury and receipt verification toolkit

The toolkit verifies native XLM transaction records, ledger snapshots and
fairness receipts, using exact integer stroops. It is independent of any one
application. Keep new checks and examples usable with public Testnet or
synthetic data, and free of any app's backend. Read
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before adding a command.

Everyone taking part is expected to follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Local setup

Use Node.js 24 or later.

```sh
npm ci
npm run lint
npm run test:coverage
npm run treasury -- reconcile-file examples/testnet-reconciliation.json
```

The tests and the offline examples need no network, wallets or credentials.
Horizon and football-data.org are mocked. CI runs the same lint and coverage
commands on every pull request. See [examples/README.md](examples/README.md)
for an input to every command, including how to create a fresh Testnet
payment for the live Horizon commands.

## Submitting changes

- Choose a scoped issue or open one describing the behavior and how to verify it.
- Keep amount calculations exact with integer stroops. Add or update a focused
  test when changing verification or reconciliation behavior. Coverage of
  `treasury/` and `fairness/` must stay at 100% of lines and functions.
- Document a new or changed input format in
  [docs/receipt-schema.md](docs/receipt-schema.md) and its JSON Schema, and add
  an example under `examples/`.
- Use synthetic records or public Testnet transaction data in tests. Keep
  signing keys, private ledger exports, and customer data out of issues,
  commits, and pull requests.
- Open a pull request against the repository default branch (`main`) and fill
  in the pull request template. Link the issue and include what changed, the
  test commands you ran, and any compatibility considerations. Maintainers
  review the behavior, test coverage, and CI results before merging.

For security reports, follow [SECURITY.md](SECURITY.md).
