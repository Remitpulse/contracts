## What this changes

<!-- One or two sentences. Link the issue: "Closes #123". -->

## How it was verified

<!-- Commands you ran and what they printed. Include example inputs if you added any. -->

- [ ] `npm run lint`
- [ ] `npm run test:coverage`
- [ ] Ran the affected command against `examples/` (or a public Testnet hash, for Horizon commands)

## Checklist

- [ ] Amounts stay exact: integer stroops as strings or `BigInt`, never floating point
- [ ] New or changed checks have focused tests, and Horizon or provider calls are mocked
- [ ] New input formats are documented in `docs/receipt-schema.md` with an example in `examples/`
- [ ] Testnet only: no Mainnet endpoints, passphrases or funded keys
- [ ] No secret keys, private ledger exports or personal data in code, fixtures or this description

## Compatibility

<!-- Does this change a command's arguments, output fields or exit status? If so, describe the change. -->
