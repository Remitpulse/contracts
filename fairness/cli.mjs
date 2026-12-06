import { runFairness } from './verify.mjs'

try {
  console.log(await runFairness(process.argv.slice(2), {
    token: process.env.FOOTBALL_DATA_TOKEN || process.env.CASINO_FOOTBALL_DATA_TOKEN,
  }))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
