import { readFile } from 'node:fs/promises'
import { verifyDiceReceipt } from './dice.mjs'
import { verifyFootballSource } from './football-source.mjs'
import { verifySportsPayout } from './sports.mjs'

export const usage = 'Use <dice-receipt.json> [recorded-commitment] or --sports / --football-source <sports-ticket.json>.'

/**
 * Verifies one receipt file and resolves to a confirmation message, or
 * rejects with the reason the receipt failed. `token` and `fetcher` are only
 * used by --football-source.
 */
export async function runFairness(args, { token, fetcher } = {}) {
  const provider = args[0] === '--football-source'
  const sports = provider || args[0] === '--sports'
  const [file, expectedCommitment, ...extra] = sports ? args.slice(1) : args
  if (!file || extra.length || (sports && expectedCommitment !== undefined)) throw new Error(usage)
  const receipt = JSON.parse(await readFile(file, 'utf8'))
  if (provider) {
    if (!(await verifyFootballSource(receipt, token, fetcher))) {
      throw new Error('The ticket does not match the provider’s current result.')
    }
    return 'Verified simulated payout and current provider result.'
  }
  if (sports) {
    if (!verifySportsPayout(receipt)) throw new Error('The simulated sports payout did not match.')
    return 'Verified simulated sports payout arithmetic.'
  }
  if (!verifyDiceReceipt(receipt)) {
    throw new Error('The Dice commitment, roll or payout did not match.')
  }
  if (expectedCommitment !== undefined && receipt.commitment !== expectedCommitment) {
    throw new Error('The receipt does not match the separately recorded commitment.')
  }
  return 'Verified Dice commitment, roll and payout.'
}
