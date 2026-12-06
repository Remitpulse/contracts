import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, describe, test } from 'node:test'
import { runFairness, usage } from './verify.mjs'

const example = name => fileURLToPath(new URL('../examples/' + name, import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'rp-fairness-'))
after(() => rmSync(scratch, { recursive: true, force: true }))
const altered = (name, changes) => {
  const file = join(scratch, name)
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(example(name), 'utf8')), ...changes }))
  return file
}

describe('dice receipts', () => {
  const commitment = '66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925'

  test('verifies the example receipt with and without a saved commitment', async () => {
    assert.equal(await runFairness([example('dice-receipt.json')]), 'Verified Dice commitment, roll and payout.')
    assert.equal(await runFairness([example('dice-receipt.json'), commitment]), 'Verified Dice commitment, roll and payout.')
  })

  test('rejects a receipt that differs from the saved commitment', async () => {
    await assert.rejects(runFairness([example('dice-receipt.json'), '0'.repeat(64)]), /separately recorded commitment/)
  })

  test('rejects a tampered receipt', async () => {
    await assert.rejects(runFairness([altered('dice-receipt.json', { roll: 1336 })]), /commitment, roll or payout did not match/)
  })
})

describe('sports tickets', () => {
  test('verifies the example tickets', async () => {
    for (const name of ['sports-ticket.json', 'football-ticket.json']) {
      assert.equal(await runFairness(['--sports', example(name)]), 'Verified simulated sports payout arithmetic.')
    }
  })

  test('rejects a wrong payout', async () => {
    await assert.rejects(runFairness(['--sports', altered('sports-ticket.json', { payout: '1' })]), /payout did not match/)
  })
})

describe('football provider check', () => {
  const finished = { id: 123, status: 'FINISHED', score: { duration: 'REGULAR', fullTime: { home: 2, away: 1 } } }
  const provider = match => async url => {
    assert.equal(url, 'https://api.football-data.org/v4/matches/123')
    return Response.json(match)
  }

  test('confirms the ticket against the provider result', async () => {
    assert.equal(
      await runFairness(['--football-source', example('football-ticket.json')], { token: 't', fetcher: provider(finished) }),
      'Verified simulated payout and current provider result.',
    )
  })

  test('rejects a ticket that no longer matches the provider', async () => {
    const corrected = { ...finished, score: { duration: 'REGULAR', fullTime: { home: 1, away: 1 } } }
    await assert.rejects(
      runFairness(['--football-source', example('football-ticket.json')], { token: 't', fetcher: provider(corrected) }),
      /does not match the provider/,
    )
  })

  test('requires a token and a provider football ticket', async () => {
    await assert.rejects(runFairness(['--football-source', example('football-ticket.json')]), /FOOTBALL_DATA_TOKEN/)
    await assert.rejects(runFairness(['--football-source', example('sports-ticket.json')], { token: 't' }), /provider football ticket/)
  })
})

test('rejects missing files, extra arguments and malformed JSON', async () => {
  for (const args of [[], ['--sports'], ['--football-source'], ['--sports', 'a.json', 'b'], ['a.json', 'b', 'c']]) {
    await assert.rejects(runFairness(args), { message: usage })
  }
  const broken = join(scratch, 'broken.json')
  writeFileSync(broken, '{')
  await assert.rejects(runFairness([broken]), SyntaxError)
  await assert.rejects(runFairness([join(scratch, 'missing.json')]), { code: 'ENOENT' })
})
