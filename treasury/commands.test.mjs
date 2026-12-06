import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, describe, test } from 'node:test'
import { Keypair } from '@stellar/stellar-sdk'
import { buildLedger } from '../examples/build-ledger.mjs'
import { runTreasury, usage } from './commands.mjs'

const example = name => fileURLToPath(new URL('../examples/' + name, import.meta.url))
const treasury = Keypair.random().publicKey()
const player = Keypair.random().publicKey()
const txHash = 'ab'.repeat(32)
const scratch = mkdtempSync(join(tmpdir(), 'rp-commands-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

function scratchFile(name, contents) {
  const file = join(scratch, name)
  writeFileSync(file, typeof contents === 'string' ? contents : JSON.stringify(contents))
  return file
}

/** Minimal stand-in for Horizon.Server covering the calls the commands make. */
function fakeHorizon({ accounts = {}, transactions = {}, operations = {} } = {}) {
  const calls = []
  const notFound = () => Object.assign(new Error('Not Found'), { response: { status: 404 } })
  return {
    calls,
    loadAccount: async id => {
      calls.push(['loadAccount', id])
      if (!accounts[id]) throw notFound()
      return { id, balances: accounts[id] }
    },
    transactions: () => ({
      transaction: id => ({
        call: async () => {
          calls.push(['transaction', id])
          if (!transactions[id]) throw notFound()
          return transactions[id]
        },
      }),
    }),
    operations: () => ({
      forTransaction: id => ({
        limit: limit => ({
          call: async () => {
            calls.push(['operations', id, limit])
            return { records: operations[id] ?? [] }
          },
        }),
      }),
    }),
  }
}

const run = (args, horizon = fakeHorizon()) => runTreasury(args, { connect: () => horizon })
const offline = args => runTreasury(args, { connect: () => assert.fail('offline commands must not contact Horizon') })

test('rejects unknown commands with the usage text', async () => {
  await assert.rejects(offline([]), { message: usage })
  await assert.rejects(offline(['transfer']), { message: usage })
})

describe('balance', () => {
  const horizon = fakeHorizon({
    accounts: {
      [treasury]: [
        { asset_type: 'credit_alphanum4', asset_code: 'USDC', balance: '5.0000000' },
        { asset_type: 'native', balance: '100.0000001' },
      ],
    },
  })

  test('reports the native XLM balance in exact stroops', async () => {
    assert.deepEqual(await run(['balance', treasury], horizon), {
      network: 'Stellar Testnet', account: treasury, asset: 'XLM', amount: '100.0000001', stroops: '1000000001',
    })
    assert.deepEqual(horizon.calls.at(-1), ['loadAccount', treasury])
  })

  test('validates the address before contacting Horizon', async () => {
    const quiet = fakeHorizon()
    await assert.rejects(run(['balance', 'not-an-address'], quiet), /G-address/)
    await assert.rejects(run(['balance'], quiet), /G-address/)
    assert.deepEqual(quiet.calls, [])
  })

  test('fails when the account has no native balance entry or does not exist', async () => {
    await assert.rejects(run(['balance', treasury], fakeHorizon({ accounts: { [treasury]: [] } })), /no native XLM/)
    await assert.rejects(run(['balance', treasury], fakeHorizon()), /Not Found/)
  })
})

describe('reconcile', () => {
  const horizon = fakeHorizon({ accounts: { [treasury]: [{ asset_type: 'native', balance: '3.0000000' }] } })

  test('computes the signed difference between treasury and liabilities', async () => {
    assert.deepEqual(await run(['reconcile', treasury, '25000000'], horizon), {
      network: 'Stellar Testnet', account: treasury, asset: 'XLM', amount: '3.0000000', stroops: '30000000',
      liabilities: '25000000', grossDifference: '5000000',
    })
    assert.equal((await run(['reconcile', treasury, '30000001'], horizon)).grossDifference, '-1')
  })

  test('preserves liabilities beyond the JavaScript safe integer range', async () => {
    const result = await run(['reconcile', treasury, '9007199254740993'], horizon)
    assert.equal(result.liabilities, '9007199254740993')
    assert.equal(result.grossDifference, '-9007199224740993')
  })

  test('requires integer stroop liabilities before contacting Horizon', async () => {
    const quiet = fakeHorizon()
    for (const liabilities of [undefined, '', '1.5', '-1', '1e6', '1'.repeat(31)]) {
      await assert.rejects(run(['reconcile', treasury, liabilities], quiet), /integer stroops/)
    }
    assert.deepEqual(quiet.calls, [])
  })
})

describe('status', () => {
  test('reports confirmed, failed and not-found transfers', async () => {
    const horizon = fakeHorizon({ transactions: { [txHash]: { hash: txHash, successful: true, ledger_attr: 7 } } })
    assert.deepEqual(await run(['status', txHash], horizon),
      { network: 'Stellar Testnet', hash: txHash, status: 'confirmed', ledger: 7 })
    const failed = fakeHorizon({ transactions: { [txHash]: { hash: txHash, successful: false, ledger_attr: 7 } } })
    assert.equal((await run(['status', txHash], failed)).status, 'failed')
    assert.deepEqual(await run(['status', txHash], fakeHorizon()),
      { network: 'Stellar Testnet', hash: txHash, status: 'not-found', ledger: null })
  })

  test('rejects malformed hashes and extra arguments', async () => {
    await assert.rejects(run(['status', txHash.toUpperCase()]), /lowercase Stellar transaction hash/)
    await assert.rejects(run(['status', txHash, treasury]), /Use status <transaction hash>/)
  })
})

describe('receipt and receipt-file', () => {
  const payment = { type: 'payment', asset_type: 'native', from: player, to: treasury, amount: '1.0000001' }
  const horizonWith = (operations, transaction = {}) => fakeHorizon({
    transactions: { [txHash]: { hash: txHash, successful: true, ledger_attr: 99, ...transaction } },
    operations: { [txHash]: operations },
  })
  const expected = {
    network: 'Stellar Testnet', hash: txHash, ledger: 99,
    payment: { direction: 'inbound', from: player, to: treasury, amount: '1.0000001', asset: 'XLM', stroops: '10000001' },
  }

  test('reports a single native treasury payment', async () => {
    const horizon = horizonWith([payment])
    assert.deepEqual(await run(['receipt', txHash, treasury], horizon), expected)
    assert.deepEqual(horizon.calls, [['transaction', txHash], ['operations', txHash, 100]])
  })

  test('reports outbound payments from the treasury', async () => {
    const result = await run(['receipt', txHash, treasury], horizonWith([{ ...payment, from: treasury, to: player }]))
    assert.equal(result.payment.direction, 'outbound')
  })

  test('checks the optional direction, amount and counterparty', async () => {
    assert.deepEqual(await run(['receipt', txHash, treasury, 'inbound', '10000001', player], horizonWith([payment])), expected)
    await assert.rejects(run(['receipt', txHash, treasury, 'outbound', '10000001', player], horizonWith([payment])), /does not match/)
    await assert.rejects(run(['receipt', txHash, treasury, 'inbound', '10000002', player], horizonWith([payment])), /does not match/)
    await assert.rejects(run(['receipt', txHash, treasury, 'inbound', '10000001', treasury], horizonWith([payment])), /does not match/)
  })

  test('requires all three expectation fields or none', async () => {
    for (const partial of [['inbound'], ['inbound', '10000001'], ['inbound', '10000001', player, 'extra']]) {
      await assert.rejects(run(['receipt', txHash, treasury, ...partial]), /all three receipt fields/)
    }
    await assert.rejects(run(['receipt', txHash, treasury, 'sideways', '1', player]), /inbound or outbound/)
  })

  test('rejects failed, multi-operation, non-native and unrelated transactions', async () => {
    const message = /exactly one native XLM treasury payment/
    await assert.rejects(run(['receipt', txHash, treasury], horizonWith([payment], { successful: false })), message)
    await assert.rejects(run(['receipt', txHash, treasury], horizonWith([payment, payment])), message)
    await assert.rejects(run(['receipt', txHash, treasury], horizonWith([payment, { type: 'bump_sequence' }])), message)
    await assert.rejects(run(['receipt', txHash, treasury], horizonWith([{ ...payment, asset_type: 'credit_alphanum4' }])), message)
    await assert.rejects(run(['receipt', txHash, treasury], horizonWith([{ ...payment, to: player, from: player }])), message)
    await assert.rejects(run(['receipt', txHash, treasury], horizonWith([])), message)
  })

  test('validates the hash and treasury address before contacting Horizon', async () => {
    const quiet = fakeHorizon()
    await assert.rejects(run(['receipt', 'abc', treasury], quiet), /transaction hash/)
    await assert.rejects(run(['receipt', txHash, 'GABC'], quiet), /G-address/)
    assert.deepEqual(quiet.calls, [])
  })

  test('verifies a downloaded transfer record against Horizon', async () => {
    const record = { network: 'stellar-testnet', hash: txHash, direction: 'inbound', stroops: '10000001', counterparty: player }
    const file = scratchFile('transfer.json', record)
    assert.deepEqual(await run(['receipt-file', file, treasury], horizonWith([payment])), expected)
    const wrongAmount = scratchFile('wrong-amount.json', { ...record, stroops: '10000000' })
    await assert.rejects(run(['receipt-file', wrongAmount, treasury], horizonWith([payment])), /does not match/)
  })

  test('accepts the committed example transfer record format', async () => {
    const record = JSON.parse(readFileSync(example('testnet-transfer.json'), 'utf8'))
    const horizon = fakeHorizon({
      transactions: { [record.hash]: { hash: record.hash, successful: true, ledger_attr: 1 } },
      operations: { [record.hash]: [{ ...payment, from: record.counterparty, to: record.treasury }] },
    })
    const result = await run(['receipt-file', example('testnet-transfer.json'), record.treasury], horizon)
    assert.equal(result.payment.stroops, record.stroops)
  })

  test('rejects malformed or non-Testnet transfer records', async () => {
    const record = { network: 'stellar-testnet', hash: txHash, direction: 'inbound', stroops: '10000001', counterparty: player }
    await assert.rejects(run(['receipt-file', scratchFile('mainnet.json', { ...record, network: 'stellar-mainnet' }), treasury]), /Stellar Testnet transfer record/)
    await assert.rejects(run(['receipt-file', scratchFile('null.json', 'null'), treasury]), /Stellar Testnet transfer record/)
    await assert.rejects(run(['receipt-file', scratchFile('fraction.json', { ...record, stroops: '1.5' }), treasury]), /integer stroops/)
    await assert.rejects(run(['receipt-file', scratchFile('broken.json', '{'), treasury]), SyntaxError)
    await assert.rejects(run(['receipt-file']), /Use receipt-file/)
    await assert.rejects(run(['receipt-file', 'a.json', treasury, 'inbound', '1', player]), /Use receipt-file/)
  })
})

describe('reconcile-file (offline)', () => {
  test('verifies the example summaries', async () => {
    assert.deepEqual(await offline(['reconcile-file', example('testnet-reconciliation.json')]), {
      network: 'stellar-testnet', liabilitiesStroops: '25000000', treasuryCompared: true,
    })
    assert.deepEqual(await offline(['reconcile-file', example('testnet-reconciliation-no-treasury.json')]), {
      network: 'stellar-testnet', liabilitiesStroops: '25000000', treasuryCompared: false,
    })
  })

  test('compares the summary with a ledger snapshot from the same cutoff', async () => {
    const ledger = buildLedger(join(scratch, 'ledger.sqlite'))
    assert.deepEqual(await offline(['reconcile-file', example('testnet-reconciliation.json'), ledger]), {
      network: 'stellar-testnet', liabilitiesStroops: '25000000', treasuryCompared: true, ledgerTotalsMatch: true,
    })
    const summary = scratchFile('different.json', {
      network: 'stellar-testnet', availableStroops: '20000001', reservedStroops: '4999999',
      liabilitiesStroops: '25000000', treasuryStroops: null, grossDifferenceStroops: null,
    })
    await assert.rejects(offline(['reconcile-file', summary, ledger]), /differs from the summary in: availableStroops, reservedStroops/)
  })

  test('rejects inconsistent summaries and bad arguments', async () => {
    const summary = scratchFile('bad.json', {
      network: 'stellar-testnet', availableStroops: '1', reservedStroops: '1', liabilitiesStroops: '3',
      treasuryStroops: null, grossDifferenceStroops: null,
    })
    await assert.rejects(offline(['reconcile-file', summary]), /liabilities do not match/)
    await assert.rejects(offline(['reconcile-file']), /Use reconcile-file/)
    await assert.rejects(offline(['reconcile-file', summary, 'ledger.sqlite', 'extra']), /Use reconcile-file/)
    await assert.rejects(offline(['reconcile-file', join(scratch, 'missing.json')]), { code: 'ENOENT' })
  })
})

describe('envelope (offline)', () => {
  const recorded = '4189578da4d1184683acf65d4c4a4bd1b24d509547ac5ec8f0dc1ed5a9789250'

  test('inspects the example envelope', async () => {
    assert.deepEqual(await offline(['envelope', example('testnet-envelope.xdr'), recorded]), {
      network: 'Stellar Testnet', hash: recorded, expiresAt: '2030-01-01T00:00:00.000Z', signatures: 1,
    })
  })

  test('rejects a different recorded hash and bad arguments', async () => {
    await assert.rejects(offline(['envelope', example('testnet-envelope.xdr'), 'cd'.repeat(32)]), /does not match/)
    await assert.rejects(offline(['envelope', example('testnet-envelope.xdr')]), /Use envelope/)
    await assert.rejects(offline(['envelope', example('testnet-envelope.xdr'), recorded, 'extra']), /Use envelope/)
  })
})
