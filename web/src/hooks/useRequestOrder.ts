import type { Hex } from 'viem'

import type { OrderRequest } from '@/app/api/request-order/route'

export async function getOrderRequest({
  account,
  ids,
  quantities,
}: OrderRequest) {
  const response = await fetch('/api/request-order', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ account, ids, quantities }),
  })

  const json = await response.json()

  if (json.error) {
    throw new Error(json.error)
  }

  return json.data as {
    claimId: Hex
    encodedMessageAndData: Hex
    accountType: 'farcaster' | 'phone'
  }
}
