import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { Account, Asset, Keypair, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk'
import { inspectEnvelope, matchesPaymentEnvelope } from './envelope.mjs'

test('inspects the signed envelope expiry only when its Testnet hash matches the ledger', () => {
  const signer = Keypair.random()
  const tx = new TransactionBuilder(new Account(signer.publicKey(), '0'), {
    fee: '100', networkPassphrase: Networks.TESTNET,
  }).setTimebounds(0, 1800000000)
    .addOperation(Operation.bumpSequence({ bumpTo: '5' })).build()
  tx.sign(signer)
  const hash = Buffer.from(tx.hash()).toString('hex')
  assert.deepEqual(inspectEnvelope(tx.toXdr(), hash), {
    hash, expiresAt: '2027-01-15T08:00:00.000Z', signatures: 1,
  })
  const mainnetHash = Buffer.from(TransactionBuilder.fromXDR(tx.toXdr(), Networks.PUBLIC).hash()).toString('hex')
  assert.throws(() => inspectEnvelope(tx.toXdr(), mainnetHash), /does not match/)

  const directory = mkdtempSync(join(tmpdir(), 'rp-envelope-'))
  try {
    const file = join(directory, 'transfer.xdr')
    writeFileSync(file, tx.toXdr(), { mode: 0o600 })
    const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url))
    const output = execFileSync(process.execPath, [cli, 'envelope', file, hash], { encoding: 'utf8' })
    assert.deepEqual(JSON.parse(output), {
      network: 'Stellar Testnet', hash, expiresAt: '2027-01-15T08:00:00.000Z', signatures: 1,
    })
    assert.equal(output.includes(tx.toXdr()), false)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})


test('payment audit requires a valid signature from the transaction source', () => {
  const source = Keypair.random()
  const destination = Keypair.random().publicKey()
  const tx = new TransactionBuilder(new Account(source.publicKey(), '0'), {
    fee: '100', networkPassphrase: Networks.TESTNET,
  }).setTimebounds(0, 1800000000)
    .addOperation(Operation.payment({ destination, asset: Asset.native(), amount: '1.0000001' }))
    .build()
  const hash = Buffer.from(tx.hash()).toString('hex')
  tx.sign(Keypair.random())
  assert.equal(matchesPaymentEnvelope(tx.toXdr(), hash, '10000001', 'withdrawal', destination), false)
  tx.sign(source)
  assert.equal(matchesPaymentEnvelope(tx.toXdr(), hash, '10000001', 'withdrawal', destination), true)
})

test('reports no expiry for unbounded envelopes and rejects fee-bump envelopes', () => {
  const signer = Keypair.random()
  const tx = new TransactionBuilder(new Account(signer.publicKey(), '0'), {
    fee: '100', networkPassphrase: Networks.TESTNET,
  }).setTimeout(0)
    .addOperation(Operation.bumpSequence({ bumpTo: '5' })).build()
  tx.sign(signer)
  const hash = Buffer.from(tx.hash()).toString('hex')
  assert.deepEqual(inspectEnvelope(tx.toXdr(), hash), { hash, expiresAt: null, signatures: 1 })

  const feeBump = TransactionBuilder.buildFeeBumpTransaction(signer, '200', tx, Networks.TESTNET)
  assert.throws(() => inspectEnvelope(feeBump.toXDR(), hash), /original Stellar transaction/)
})

test('payment audit checks the operation count, type, asset, amount and deposit source', () => {
  const player = Keypair.random()
  const treasury = Keypair.random().publicKey()
  const envelope = (...operations) => {
    const builder = new TransactionBuilder(new Account(player.publicKey(), '0'), {
      fee: '100', networkPassphrase: Networks.TESTNET,
    }).setTimeout(0)
    for (const operation of operations) builder.addOperation(operation)
    const tx = builder.build()
    tx.sign(player)
    return [tx.toXdr(), Buffer.from(tx.hash()).toString('hex')]
  }
  const pay = (options = {}) => Operation.payment({ destination: treasury, asset: Asset.native(), amount: '1', ...options })
  const deposit = (xdr, hash, amount = '10000000', wallet = player.publicKey()) =>
    matchesPaymentEnvelope(xdr, hash, amount, 'deposit', wallet)

  assert.equal(deposit(...envelope(pay())), true)
  assert.equal(deposit(...envelope(pay()), '10000000', treasury), false)
  assert.equal(deposit(...envelope(pay()), '10000001'), false)
  assert.equal(deposit(...envelope(pay({ source: treasury }))), false)
  assert.equal(deposit(...envelope(pay(), pay())), false)
  assert.equal(deposit(...envelope(Operation.bumpSequence({ bumpTo: '5' }))), false)
  assert.equal(deposit(...envelope(pay({ asset: new Asset('USDC', treasury) }))), false)
})
