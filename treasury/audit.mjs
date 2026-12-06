import { auditLedger } from './ledger-audit.mjs'

const discrepancyFields = [
  'balanceMismatches', 'reservationMismatches', 'depositCreditMismatches', 'pendingWithoutPlayer',
  'invalidPendingEnvelopes', 'withdrawalOutcomeMismatches', 'failedDepositMismatches', 'signedWithoutDeposit',
]

/**
 * Audits one SQLite ledger, or a backup and its restored copy. Resolves to the
 * audit summary and whether it contains reconciliation discrepancies.
 */
export function runAudit(args) {
  const [file, restored, ...extra] = args
  if (!file || extra.length) throw new Error('Usage: npm run treasury:audit -- <ledger.sqlite> [restored.sqlite]')
  const source = auditLedger(file)
  if (restored && JSON.stringify(source) !== JSON.stringify(auditLedger(restored))) {
    throw new Error('The restored ledger does not match the source audit.')
  }
  return {
    result: restored ? { ...source, restoredMatches: true } : source,
    discrepancies: discrepancyFields.some(field => source[field]),
  }
}
