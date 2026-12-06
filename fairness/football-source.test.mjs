import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verifyFootballSource } from './football-source.mjs'

const receipt = {
  event: 'football-data:123', state: 'Won', selection: 1,
  price: 320, stake: '10000001', payout: '32000003', score: '2–2',
}
const match = {
  id: 123, status: 'FINISHED',
  score: { duration: 'PENALTY_SHOOTOUT', fullTime: { home: 4, away: 3 }, regularTime: { home: 2, away: 2 } },
}

test('checks the same provider match and uses regulation time', async () => {
  assert.equal(await verifyFootballSource(receipt, 'test-token', async (url, options) => {
    assert.equal(url, 'https://api.football-data.org/v4/matches/123')
    assert.equal(options.headers['X-Auth-Token'], 'test-token')
    assert.equal(options.redirect, 'error')
    return Response.json(match)
  }), true)
  assert.equal(await verifyFootballSource(receipt, 'test-token', async () => Response.json({
    ...match, score: { ...match.score, regularTime: { home: 2, away: 1 } },
  })), false)
  await assert.rejects(verifyFootballSource(receipt, 'test-token', async () => Response.json({
    ...match, id: 456,
  })), /requested match/)
})

test('reports provider errors and unfinished or incomplete matches', async () => {
  const reply = body => async () => Response.json(body)
  await assert.rejects(verifyFootballSource(receipt, 't', async () => new Response('', { status: 429 })), /HTTP 429/)
  assert.equal(await verifyFootballSource(receipt, 't', reply({ ...match, status: 'IN_PLAY' })), false)
  for (const regularTime of [undefined, { home: -1, away: 2 }, { home: 2, away: 2.5 }, { home: 2 }]) {
    assert.equal(await verifyFootballSource(receipt, 't', reply({ ...match, score: { ...match.score, regularTime } })), false)
  }
  assert.equal(await verifyFootballSource(receipt, 't', reply({ ...match, score: undefined })), false)
  assert.equal(await verifyFootballSource(receipt, 't', reply({
    ...match, score: { duration: 'REGULAR', fullTime: { home: 2, away: 2 } },
  })), true)
})

test('void tickets must match the provider status', async () => {
  const voided = { ...receipt, state: 'Void', payout: receipt.stake, score: 'CANCELLED' }
  assert.equal(await verifyFootballSource(voided, 't', async () => Response.json({ id: 123, status: 'CANCELLED' })), true)
  assert.equal(await verifyFootballSource(voided, 't', async () => Response.json({ id: 123, status: 'AWARDED' })), false)
})

test('rejects tickets without a provider match ID', async () => {
  for (const event of [undefined, 'football-data:0', 'other:123']) {
    await assert.rejects(verifyFootballSource({ ...receipt, event }, 't', assert.fail), /settled provider football ticket/)
  }
  await assert.rejects(verifyFootballSource(null, 't', assert.fail), /settled provider football ticket/)
})
