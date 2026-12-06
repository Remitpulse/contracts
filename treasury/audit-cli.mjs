import { runAudit } from './audit.mjs'

try {
  const { result, discrepancies } = runAudit(process.argv.slice(2))
  console.log(JSON.stringify(result, null, 2))
  if (discrepancies) {
    console.error('The Testnet ledger contains reconciliation discrepancies.')
    process.exitCode = 1
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
