// End-to-end checks of the executable wrappers: output stream, error prefix
// and exit status. Only offline commands run here; the live commands are
// covered with a mocked Horizon in commands.test.mjs.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { buildLedger } from '../examples/build-ledger.mjs'

const path = relative => fileURLToPath(new URL('../' + relative, import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'rp-cli-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

function cli(script, args, env = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [path(script), ...args], {
    encoding: 'utf8', env: { PATH: process.env.PATH, ...env },
  })
  return { status, stdout, stderr }
}

test('treasury CLI prints JSON results and exits 0', () => {
  const { status, stdout, stderr } = cli('treasury/cli.mjs', ['reconcile-file', path('examples/testnet-reconciliation.json')])
  assert.equal(status, 0, stderr)
  assert.deepEqual(JSON.parse(stdout), { network: 'stellar-testnet', liabilitiesStroops: '25000000', treasuryCompared: true })
})

test('treasury CLI reports failures on stderr and exits 1', () => {
  const { status, stdout, stderr } = cli('treasury/cli.mjs', ['unknown'])
  assert.equal(status, 1)
  assert.equal(stdout, '')
  assert.match(stderr, /^Treasury check failed: Use balance, reconcile/)
})

test('audit CLI exits 0 for a clean ledger and 1 with discrepancies', () => {
  const ledger = buildLedger(join(scratch, 'ledger.sqlite'))
  const clean = cli('treasury/audit-cli.mjs', [ledger, ledger])
  assert.equal(clean.status, 0, clean.stderr)
  assert.equal(JSON.parse(clean.stdout).restoredMatches, true)

  const drifted = join(scratch, 'drifted.sqlite')
  copyFileSync(ledger, drifted)
  const db = new DatabaseSync(drifted)
  db.exec("UPDATE player SET testnet = testnet + 1 WHERE id = 'alice'")
  db.close()
  const failing = cli('treasury/audit-cli.mjs', [drifted])
  assert.equal(failing.status, 1)
  assert.equal(JSON.parse(failing.stdout).balanceMismatches, 1)
  assert.match(failing.stderr, /contains reconciliation discrepancies/)

  const usage = cli('treasury/audit-cli.mjs', [])
  assert.equal(usage.status, 1)
  assert.match(usage.stderr, /^Usage: npm run treasury:audit/)
})

test('fairness CLI verifies receipts and exits 1 on mismatch', () => {
  const ok = cli('fairness/cli.mjs', [path('examples/dice-receipt.json')])
  assert.equal(ok.status, 0, ok.stderr)
  assert.equal(ok.stdout, 'Verified Dice commitment, roll and payout.\n')

  const mismatch = cli('fairness/cli.mjs', [path('examples/dice-receipt.json'), '0'.repeat(64)])
  assert.equal(mismatch.status, 1)
  assert.match(mismatch.stderr, /separately recorded commitment/)
})

test('fairness CLI asks for a provider token before any network request', () => {
  const { status, stderr } = cli('fairness/cli.mjs', ['--football-source', path('examples/football-ticket.json')])
  assert.equal(status, 1)
  assert.match(stderr, /Set FOOTBALL_DATA_TOKEN/)
})

test('treasury CLI validates live-command arguments before any Horizon request', () => {
  const { status, stderr } = cli('treasury/cli.mjs', ['balance', 'not-an-address'])
  assert.equal(status, 1)
  assert.match(stderr, /Provide a Stellar G-address/)
})
