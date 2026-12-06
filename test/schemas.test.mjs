// Keeps docs/schemas in step with the verifiers: every example must match its
// schema, and inputs the schema accepts or rejects must get the same answer
// from the code.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import Ajv from 'ajv/dist/2020.js'
import { verifyDiceReceipt } from '../fairness/dice.mjs'
import { verifySportsPayout } from '../fairness/sports.mjs'
import { receiptExpectation } from '../treasury/native.mjs'
import { verifyReconciliation } from '../treasury/reconciliation.mjs'

const read = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'))
const ajv = new Ajv({ allErrors: true, strict: true, strictRequired: false })
const compiled = new Map()
const schema = name => {
  if (!compiled.has(name)) compiled.set(name, ajv.compile(read(`docs/schemas/${name}.schema.json`)))
  return compiled.get(name)
}
const accepts = (fn, ...args) => {
  try {
    return fn(...args) !== false
  } catch {
    return false
  }
}

const cases = [
  {
    schema: 'dice-receipt',
    examples: ['examples/dice-receipt.json'],
    verify: receipt => verifyDiceReceipt(receipt),
    invalid: [{ version: 2 }, { stake: '0' }, { stake: 10000001 }, { target: 99 }, { serverSeed: 'AB'.repeat(32) }],
  },
  {
    schema: 'sports-ticket',
    examples: ['examples/sports-ticket.json', 'examples/football-ticket.json'],
    verify: ticket => verifySportsPayout(ticket),
    invalid: [{ state: 'Open' }, { price: 99 }, { stake: '01' }, { payout: 23500002 }],
  },
  {
    schema: 'transfer-record',
    examples: ['examples/testnet-transfer.json'],
    verify: record => record.network === 'stellar-testnet' && /^[a-f0-9]{64}$/.test(record.hash) &&
      accepts(receiptExpectation, record.direction, record.stroops, record.counterparty),
    invalid: [{ network: 'stellar-mainnet' }, { direction: 'in' }, { stroops: '0' }, { stroops: '1.5' }, { hash: 'AB'.repeat(32) }],
  },
  {
    schema: 'reconciliation-summary',
    examples: ['examples/testnet-reconciliation.json', 'examples/testnet-reconciliation-no-treasury.json'],
    verify: summary => verifyReconciliation(summary),
    invalid: [{ network: 'stellar-mainnet' }, { reservedStroops: 5000000 }, { reservedStroops: '-1' }, { availableStroops: '020000000' }],
  },
]

for (const { schema: name, examples, verify, invalid } of cases) {
  const validate = schema(name)

  test(`${name}: examples match the schema and verify`, () => {
    for (const path of examples) {
      const input = read(path)
      assert.equal(validate(input), true, `${path}: ${ajv.errorsText(validate.errors)}`)
      assert.equal(accepts(verify, input), true, path)
    }
  })

  test(`${name}: schema and verifier reject the same malformed inputs`, () => {
    const base = read(examples[0])
    for (const change of invalid) {
      const input = { ...base, ...change }
      assert.equal(validate(input), false, `schema accepted ${JSON.stringify(change)}`)
      assert.equal(accepts(verify, input), false, `verifier accepted ${JSON.stringify(change)}`)
    }
  })
}

test('sports-ticket: provider fields are required for football-data events', () => {
  const validate = schema('sports-ticket')
  const football = read('examples/football-ticket.json')
  for (const change of [{ score: '2-1' }, { selection: 3 }, { score: undefined }, { state: 'Void', payout: football.stake }]) {
    const input = JSON.parse(JSON.stringify({ ...football, ...change }))
    assert.equal(validate(input), false, JSON.stringify(change))
    assert.equal(verifySportsPayout(input), false, JSON.stringify(change))
  }
  const voided = { ...football, state: 'Void', payout: football.stake, score: 'CANCELLED' }
  assert.equal(validate(voided), true, ajv.errorsText(validate.errors))
  assert.equal(verifySportsPayout(voided), true)
})

test('reconciliation-summary: ledgerChecks counts are optional but typed', () => {
  const validate = schema('reconciliation-summary')
  const summary = read('examples/testnet-reconciliation.json')
  assert.equal(validate({ ...summary, ledgerChecks: { mismatchedPlayers: 0, missingPlayers: 0 } }), true)
  assert.equal(validate({ ...summary, ledgerChecks: { mismatchedPlayers: 0 } }), false)
  assert.equal(validate({ ...summary, grossDifferenceStroops: '-5' }), true)
})
