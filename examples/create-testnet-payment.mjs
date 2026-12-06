// Creates fresh inputs for the live Horizon commands (balance, reconcile,
// status, receipt and receipt-file). Stellar Testnet is reset periodically,
// so committed transaction hashes eventually disappear; run this to get new ones:
//
//   node examples/create-testnet-payment.mjs > examples/testnet-transfer.json
//
// It funds two throwaway accounts with Friendbot and sends one native XLM
// payment from the "player" to the "treasury". The secret keys are random,
// never printed and discarded on exit. Testnet only: the network passphrase
// and Horizon URL are fixed.
import { Asset, BASE_FEE, Horizon, Keypair, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk'
import { horizonUrl } from '../treasury/native.mjs'

const stroops = '10000001'
const horizon = new Horizon.Server(horizonUrl)
const treasury = Keypair.random()
const player = Keypair.random()

for (const account of [treasury, player]) {
  const response = await fetch('https://friendbot.stellar.org/?addr=' + account.publicKey(), {
    signal: AbortSignal.timeout(30000),
  })
  if (!response.ok) throw new Error('Friendbot returned HTTP ' + response.status + '.')
}

const transaction = new TransactionBuilder(await horizon.loadAccount(player.publicKey()), {
  fee: BASE_FEE, networkPassphrase: Networks.TESTNET,
}).setTimeout(60)
  .addOperation(Operation.payment({ destination: treasury.publicKey(), asset: Asset.native(), amount: '1.0000001' }))
  .build()
transaction.sign(player)
const { hash } = await horizon.submitTransaction(transaction)

console.log(JSON.stringify({
  network: 'stellar-testnet',
  hash,
  direction: 'inbound',
  stroops,
  counterparty: player.publicKey(),
  treasury: treasury.publicKey(),
}, null, 2))
console.error(`
Try:
  npm run treasury -- balance ${treasury.publicKey()}
  npm run treasury -- reconcile ${treasury.publicKey()} 25000000
  npm run treasury -- status ${hash}
  npm run treasury -- receipt ${hash} ${treasury.publicKey()} inbound ${stroops} ${player.publicKey()}
  npm run treasury -- receipt-file examples/testnet-transfer.json ${treasury.publicKey()}`)
