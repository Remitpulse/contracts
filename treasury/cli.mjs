import { Horizon } from '@stellar/stellar-sdk'
import { horizonUrl } from './native.mjs'
import { runTreasury } from './commands.mjs'

function connect() {
  const horizon = new Horizon.Server(horizonUrl)
  horizon.httpClient.defaults.timeout = 10000
  return horizon
}

try {
  console.log(JSON.stringify(await runTreasury(process.argv.slice(2), { connect }), null, 2))
} catch (error) {
  console.error('Treasury check failed:', error.message)
  process.exitCode = 1
}
