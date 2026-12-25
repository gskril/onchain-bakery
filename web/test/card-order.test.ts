import './resolve.ts'

import assert from 'node:assert/strict'
import { beforeEach, describe, it, mock } from 'node:test'
import Stripe from 'stripe'

import { ethPrice, fake } from './fakes.ts'

process.env.STRIPE_SECRET_KEY = 'sk_test_placeholder'
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_placeholder'
process.env.UPSTASH_URL = 'https://redis.test'
process.env.UPSTASH_TOKEN = 'placeholder'
// The first default account of a local Hardhat node
process.env.SIGNER_PRIVATE_KEY =
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80'

const { POST } = await import('../src/app/api/stripe/webhooks/route.ts')
const { quoteCardOrder } = await import('../src/lib/card-order.ts')

const account = '0x90F79bf6EB2c4f870365E785982E1f101E93b906'
const fullPriceCents = 2000 // 0.01 ETH at $2,000

async function deliver({
  session = 'cs_1',
  type = 'checkout.session.completed',
  amountTotal = fullPriceCents,
} = {}) {
  const payload = JSON.stringify({
    id: 'evt_1',
    object: 'event',
    type,
    data: {
      object: {
        id: session,
        payment_status: 'paid',
        currency: 'usd',
        amount_total: amountTotal,
        metadata: {
          address: account,
          tokenIds: '2',
          ethPrice: String(ethPrice),
        },
      },
    },
  })

  const signature = new Stripe('placeholder').webhooks.generateTestHeaderString(
    { payload, secret: 'whsec_placeholder' }
  )

  const request = new Request('https://web.test/api/stripe/webhooks', {
    method: 'POST',
    headers: { 'Stripe-Signature': signature },
    body: payload,
  })

  return POST(request as Parameters<typeof POST>[0])
}

beforeEach(() => {
  fake.reset()
  mock.timers.reset()
})

describe('card order pricing', () => {
  it('should charge the full price when the account has credit', async () => {
    fake.credit = 5n * 10n ** 15n
    const quote = await quoteCardOrder(account, [2n])
    assert.equal(quote.usdCents, fullPriceCents)

    // The webhook accepts exactly what was quoted
    const res = await deliver({ amountTotal: quote.usdCents })
    assert.equal(res.status, 200)
    assert.equal(fake.mints, 1)
  })

  it('should not mint when the payment was reduced by credit', async () => {
    fake.credit = 5n * 10n ** 15n
    const res = await deliver({ amountTotal: fullPriceCents / 2 })
    assert.equal(res.status, 400)
    assert.equal(fake.mints, 0)
  })
})

describe('card order minting', () => {
  it('should mint once when an event is delivered again', async () => {
    assert.equal((await deliver()).status, 200)
    assert.equal((await deliver()).status, 200)
    const type = 'checkout.session.async_payment_succeeded'
    assert.equal((await deliver({ type })).status, 200)
    assert.equal(fake.mints, 1)
  })

  it('should mint separate orders separately', async () => {
    await deliver({ session: 'cs_1' })
    await deliver({ session: 'cs_2' })
    assert.equal(fake.mints, 2)
  })

  it('should mint once when deliveries overlap', async () => {
    await Promise.allSettled([deliver(), deliver(), deliver()])
    assert.equal((await deliver()).status, 200)
    assert.equal(fake.mints, 1)
  })

  it('should mint once when the broadcast lands but its response is lost', async () => {
    fake.nextBroadcast = 'lose-response'
    await assert.rejects(deliver())
    fake.finalize()
    assert.equal((await deliver()).status, 200)
    assert.equal(fake.mints, 1)
  })

  it('should recover when the broadcast never lands', async () => {
    fake.nextBroadcast = 'drop'
    await assert.rejects(deliver())
    assert.equal(fake.mints, 0)
    assert.equal((await deliver()).status, 200)
    assert.equal(fake.mints, 1)
  })

  it('should sign again only once a lost nonce is final', async () => {
    fake.nextBroadcast = 'drop'
    await assert.rejects(deliver())
    fake.mineOther()

    await assert.rejects(deliver())
    assert.equal(fake.mints, 0)

    fake.finalize()
    assert.equal((await deliver()).status, 200)
    assert.equal(fake.mints, 1)
  })

  it('should sign again after a reverted mint is final', async () => {
    fake.nextBroadcast = 'revert'
    await assert.rejects(deliver())
    fake.finalize()
    assert.equal((await deliver()).status, 200)
    assert.equal(fake.mints, 1)
  })

  it('should not sign again when the receipt may have been pruned', async () => {
    mock.timers.enable({ apis: ['Date'], now: Date.now() })
    fake.nextBroadcast = 'lose-response'
    await assert.rejects(deliver())
    fake.finalize()
    fake.receiptsPruned = true

    mock.timers.tick(5 * 60 * 60 * 1000)
    await assert.rejects(deliver(), /by hand/)
    assert.equal(fake.mints, 1)
  })
})
