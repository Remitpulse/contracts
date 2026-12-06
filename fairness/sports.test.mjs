import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verifySportsPayout } from './sports.mjs'

const ticket = { state: 'Won', price: 235, stake: '10000001', payout: '23500002' }

test('checks that winning sports payouts round down to the nearest stroop', () => {
  assert.equal(verifySportsPayout(ticket), true)
  assert.equal(verifySportsPayout({ ...ticket, payout: '23500003' }), false)
  assert.equal(verifySportsPayout({ ...ticket, stake: '1.0000001' }), false)
})

test('void tickets refund the exact stake and losing tickets return zero', () => {
  assert.equal(verifySportsPayout({ ...ticket, state: 'Void', payout: ticket.stake }), true)
  assert.equal(verifySportsPayout({ ...ticket, state: 'Void' }), false)
  assert.equal(verifySportsPayout({ ...ticket, state: 'Lost', payout: '0' }), true)
  assert.equal(verifySportsPayout({ ...ticket, state: 'Open', payout: '0' }), false)
})


test('checks a provider football ticket against its reported regulation score', () => {
  const football = { ...ticket, event: 'football-data:123', selection: 0, score: '2–1' }
  assert.equal(verifySportsPayout(football), true)
  assert.equal(verifySportsPayout({ ...football, selection: 2 }), false)
  assert.equal(verifySportsPayout({ ...football, score: '2–2' }), false)
  assert.equal(verifySportsPayout({ ...football, selection: 1, score: '2–2' }), true)
  assert.equal(verifySportsPayout({ ...football, state: 'Lost', selection: 2, payout: '0' }), true)
  assert.equal(verifySportsPayout({ ...football, state: 'Void', score: 'CANCELLED', payout: football.stake }), true)
  assert.equal(verifySportsPayout({ ...football, state: 'Void', score: 'POSTPONED', payout: football.stake }), false)
})

test('rejects malformed tickets', () => {
  for (const alteration of [
    { price: 99 }, { price: 235.5 }, { stake: 10000001 }, { stake: '0' }, { stake: '1000000001' }, { payout: 23500002 },
  ]) {
    assert.equal(verifySportsPayout({ ...ticket, ...alteration }), false, JSON.stringify(alteration))
  }
  assert.equal(verifySportsPayout(null), false)
})

test('checks away wins and rejects malformed provider selections and scores', () => {
  const football = { ...ticket, event: 'football-data:123', selection: 2, score: '0–3' }
  assert.equal(verifySportsPayout(football), true)
  for (const alteration of [{ selection: 3 }, { selection: '2' }, { score: '0-3' }, { score: '00–3' }, { score: null }]) {
    assert.equal(verifySportsPayout({ ...football, ...alteration }), false, JSON.stringify(alteration))
  }
})
