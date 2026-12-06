import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareLedgerSummary, verifyReconciliation } from './reconciliation.mjs'

const summary = {
  network: 'stellar-testnet',
  availableStroops: '9007199254740993',
  reservedStroops: '2',
  liabilitiesStroops: '9007199254740995',
  treasuryStroops: '9007199254740994',
  grossDifferenceStroops: '-1',
}

test('checks a negative treasury difference and exact liabilities above safe integer range', () => {
  assert.equal(verifyReconciliation(summary).treasuryCompared, true)
  assert.throws(() => verifyReconciliation({ ...summary, reservedStroops: '1' }), /liabilities/)
  assert.throws(() => verifyReconciliation({ ...summary, grossDifferenceStroops: '0' }), /difference/)
  assert.throws(() => verifyReconciliation({ ...summary, network: 'stellar-mainnet' }), /Testnet/)
})

test('permits an unavailable treasury only without a recorded difference', () => {
  assert.equal(verifyReconciliation({ ...summary, treasuryStroops: null, grossDifferenceStroops: null }).treasuryCompared, false)
  assert.throws(() => verifyReconciliation({ ...summary, treasuryStroops: null }), /requires/)
})


test('compares exact exported totals against the ledger snapshot cutoff', () => {
  assert.doesNotThrow(() => compareLedgerSummary(summary, { ...summary }))
  assert.throws(() => compareLedgerSummary(summary, { ...summary, reservedStroops: '3' }), /reservedStroops/)
})


test('compares discrepancy counts when the operator export includes ledger checks', () => {
  const checked = { ...summary, ledgerChecks: { mismatchedPlayers: 1, missingPlayers: 2, reservationMismatches: 1 } }
  const ledger = { ...summary, balanceMismatches: 3, reservationMismatches: 4, pendingReservationMismatches: 1 }
  assert.doesNotThrow(() => compareLedgerSummary(checked, ledger))
  assert.throws(() => compareLedgerSummary(checked, { ...ledger, balanceMismatches: 2 }), /balanceMismatches/)
  assert.throws(() => compareLedgerSummary(checked, { ...ledger, pendingReservationMismatches: 0 }), /reservationMismatches/)
})

test('requires stroop amounts as non-negative integer strings', () => {
  for (const reservedStroops of [2, '-2', '2.0', '02', undefined]) {
    assert.throws(() => verifyReconciliation({ ...summary, reservedStroops }), /non-negative integer stroop amount/)
  }
})

test('compares optional deposit credit counts only when exported', () => {
  const checks = { mismatchedPlayers: 0, missingPlayers: 0, depositCreditMismatches: 1 }
  const ledger = { ...summary, balanceMismatches: 0, depositCreditMismatches: 1 }
  assert.doesNotThrow(() => compareLedgerSummary({ ...summary, ledgerChecks: checks }, ledger))
  assert.throws(() => compareLedgerSummary({ ...summary, ledgerChecks: checks }, { ...ledger, depositCreditMismatches: 0 }), /depositCreditMismatches/)
})
