import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { buildLedger } from '../examples/build-ledger.mjs'
import { runAudit } from './audit.mjs'

const scratch = mkdtempSync(join(tmpdir(), 'rp-audit-'))
after(() => rmSync(scratch, { recursive: true, force: true }))
const ledger = buildLedger(join(scratch, 'ledger.sqlite'))

function modifiedCopy(name, sql) {
  const file = join(scratch, name)
  copyFileSync(ledger, file)
  const db = new DatabaseSync(file)
  db.exec(sql)
  db.close()
  return file
}

test('audits the example ledger without discrepancies', () => {
  const { result, discrepancies } = runAudit([ledger])
  assert.equal(discrepancies, false)
  assert.equal(result.restoredMatches, undefined)
  assert.deepEqual(
    { ...result, pendingFingerprint: undefined, balanceFingerprint: undefined },
    {
      invalidPendingEnvelopes: 0, failedDepositMismatches: 0, signedWithoutDeposit: 0,
      pendingFingerprint: undefined, balanceFingerprint: undefined, players: 2,
      balanceMismatches: 0, reservationMismatches: 0, pendingReservationMismatches: 0,
      withdrawalOutcomeMismatches: 0, pendingWithoutPlayer: 0, depositCreditMismatches: 0,
      availableStroops: '20000000', reservedStroops: '5000000', liabilitiesStroops: '25000000',
      pendingDeposits: 1, pendingWithdrawals: 1,
    },
  )
})

test('confirms a restored copy produces the same audit', () => {
  const restored = join(scratch, 'restored.sqlite')
  copyFileSync(ledger, restored)
  const { result, discrepancies } = runAudit([ledger, restored])
  assert.equal(result.restoredMatches, true)
  assert.equal(discrepancies, false)
})

test('rejects a restored copy that differs from the source', () => {
  const restored = modifiedCopy('drifted.sqlite', "UPDATE player SET testnet = testnet + 1 WHERE id = 'alice'")
  assert.throws(() => runAudit([ledger, restored]), /restored ledger does not match/)
})

test('flags each kind of reconciliation discrepancy', () => {
  for (const [name, sql, field] of [
    ['balance', "UPDATE player SET testnet = testnet + 1 WHERE id = 'alice'", 'balanceMismatches'],
    ['reservation', "UPDATE entry SET amount = -1 WHERE kind = 'Withdrawal reserved'", 'reservationMismatches'],
    ['credit', "UPDATE deposit SET amount = '1' WHERE credited = 1 AND player = 'bob'", 'depositCreditMismatches'],
    ['orphan', "UPDATE withdrawal SET player = 'carol'", 'pendingWithoutPlayer'],
    ['envelope', "UPDATE signed_deposit SET xdr = 'damaged'", 'invalidPendingEnvelopes'],
    ['outcome', `INSERT INTO entry VALUES ('bob', 'Testnet withdrawal confirmed', 0, 'unknown')`, 'withdrawalOutcomeMismatches'],
    ['failed', "INSERT INTO failed_deposit VALUES ('unknown')", 'failedDepositMismatches'],
    ['signed', "INSERT INTO signed_deposit VALUES ('unknown', 'xdr')", 'signedWithoutDeposit'],
  ]) {
    const { result, discrepancies } = runAudit([modifiedCopy(name + '.sqlite', sql)])
    assert.equal(discrepancies, true, name)
    assert.ok(result[field] > 0, `${name} should set ${field}`)
  }
})

test('requires one or two ledger paths', () => {
  assert.throws(() => runAudit([]), /Usage: npm run treasury:audit/)
  assert.throws(() => runAudit([ledger, ledger, ledger]), /Usage: npm run treasury:audit/)
  assert.throws(() => runAudit([join(scratch, 'missing.sqlite')]), /unable to open database/)
})
