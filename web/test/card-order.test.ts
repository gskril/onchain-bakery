import './resolve.ts'

import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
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
