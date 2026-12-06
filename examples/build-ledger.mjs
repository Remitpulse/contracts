// Builds examples/testnet-ledger.sqlite from examples/testnet-ledger.sql so the
// read-only ledger audit has a synthetic snapshot to inspect:
//
//   node examples/build-ledger.mjs [output.sqlite]
import { readFileSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

export function buildLedger(output) {
  rmSync(output, { force: true })
  const db = new DatabaseSync(output)
  try {
    db.exec(readFileSync(new URL('./testnet-ledger.sql', import.meta.url), 'utf8'))
  } finally {
    db.close()
  }
  return output
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const output = process.argv[2] ?? fileURLToPath(new URL('./testnet-ledger.sqlite', import.meta.url))
  console.log('Wrote ' + buildLedger(output))
}
