import { readFile } from 'node:fs/promises'
import { compareLedgerSummary, verifyReconciliation } from './reconciliation.mjs'
import { inspectEnvelope } from './envelope.mjs'
import { lookupTransfer } from './status.mjs'
import { assertReceiptMatches, receiptExpectation, hash, nativePayments, publicKey, stroops } from './native.mjs'

export const usage = 'Use balance, reconcile, reconcile-file, status, receipt, receipt-file, or envelope. See README.md for arguments.'

/**
 * Runs one treasury command and resolves to its JSON-serializable result.
 * `connect` returns a Horizon.Server (or a compatible test double); it is
 * only called by the commands that read from Horizon.
 */
export async function runTreasury(args, { connect }) {
  const [command, input, expectedTreasury, ...expectation] = args
  switch (command) {
    case 'reconcile-file':
      return reconcileFile(input, expectedTreasury, expectation)
    case 'envelope':
      return envelope(input, expectedTreasury, expectation)
    case 'balance':
    case 'reconcile':
      return balance(connect(), command, input, expectedTreasury)
    case 'status':
      if (expectedTreasury !== undefined) throw new Error('Use status <transaction hash>.')
      return { network: 'Stellar Testnet', ...(await lookupTransfer(connect(), input)) }
    case 'receipt':
    case 'receipt-file':
      return receipt(connect, command, input, expectedTreasury, expectation)
    default:
      throw new Error(usage)
  }
}

async function reconcileFile(input, ledgerFile, extra) {
  if (!input || extra.length) {
    throw new Error('Use reconcile-file <testnet-reconciliation.json> [ledger.sqlite].')
  }
  const summary = JSON.parse(await readFile(input, 'utf8'))
  const result = verifyReconciliation(summary)
  if (ledgerFile) {
    const { auditLedger } = await import('./ledger-audit.mjs')
    compareLedgerSummary(summary, auditLedger(ledgerFile))
    result.ledgerTotalsMatch = true
  }
  return result
}

async function envelope(input, recordedHash, extra) {
  if (!input || !recordedHash || extra.length) {
    throw new Error('Use envelope <local-envelope.xdr> <recorded Testnet hash>.')
  }
  return { network: 'Stellar Testnet', ...inspectEnvelope(await readFile(input, 'utf8'), recordedHash) }
}

async function balance(horizon, command, input, liabilities) {
  if (command === 'reconcile' && !/^\d{1,30}$/.test(liabilities ?? '')) {
    throw new Error('Provide total recorded liabilities in integer stroops.')
  }
  const account = await horizon.loadAccount(publicKey(input))
  const native = account.balances.find(entry => entry.asset_type === 'native')
  if (!native) throw new Error('Account has no native XLM entry.')
  const result = { network: 'Stellar Testnet', account: account.id, asset: 'XLM', amount: native.balance, stroops: stroops(native.balance) }
  if (command === 'reconcile') {
    result.liabilities = BigInt(liabilities).toString()
    result.grossDifference = (BigInt(result.stroops) - BigInt(liabilities)).toString()
  }
  return result
}

async function receipt(connect, command, input, treasuryAddress, expectation) {
  if (expectation.length !== 0 && expectation.length !== 3) {
    throw new Error('Supply all three receipt fields: direction, stroops, and counterparty wallet.')
  }
  let receiptHash = input
  let expected = expectation.length ? receiptExpectation(...expectation) : undefined
  if (command === 'receipt-file') {
    if (!input || expectation.length) throw new Error('Use receipt-file <record.json> <treasury G-address>.')
    const record = JSON.parse(await readFile(input, 'utf8'))
    if (record?.network !== 'stellar-testnet') throw new Error('Expected a Stellar Testnet transfer record.')
    receiptHash = record.hash
    expected = receiptExpectation(record.direction, record.stroops, record.counterparty)
  }
  const treasury = publicKey(treasuryAddress)
  const horizon = connect()
  const transaction = await horizon.transactions().transaction(hash(receiptHash)).call()
  const operations = await horizon.operations().forTransaction(transaction.hash).limit(100).call()
  const payments = nativePayments(operations.records, treasury)
  if (!transaction.successful || payments.length !== 1 || operations.records.length !== 1) {
    throw new Error('Expected a successful transaction with exactly one native XLM treasury payment.')
  }
  if (expected) assertReceiptMatches(payments[0], expected)
  return { network: 'Stellar Testnet', hash: transaction.hash, ledger: transaction.ledger_attr, payment: payments[0] }
}
