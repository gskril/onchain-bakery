import { breadContract } from 'shared/contracts'
import {
  type Address,
  createWalletClient,
  encodeFunctionData,
  type Hex,
  http,
  keccak256,
  publicActions,
  TransactionReceiptNotFoundError,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

import { primaryChain } from '@/lib/constants'
import { redis } from '@/lib/redis'

type SignedMint = {
  raw: Hex
  hash: Hex
  nonce: number
  signedAt: number
}

// Some nodes only keep receipts for a few hours. Past this age, a missing receipt doesn't prove that a mint failed.
const MAX_AGE_WITHOUT_RECEIPT = 4 * 60 * 60 * 1000

/**
 * Mint a paid card order exactly once, however often Stripe delivers it.
 *
 * Every mint is signed and stored before it's broadcast, so a retry sends the
 * same transaction, which can only be included once. A new one is signed only
 * when the previous one can never be included. Throws if the mint isn't
 * confirmed, in which case it's safe to call again.
 */
export async function mintCardOrder(
  sessionId: string,
  account: Address,
  tokenIds: bigint[]
) {
  const key = `card-order:${sessionId}`
  if (await redis.get(`${key}:minted`)) return

  // TODO: create wallet client from the wagmi config
  const client = createWalletClient({
    account: privateKeyToAccount(process.env.SIGNER_PRIVATE_KEY as Hex),
    chain: primaryChain,
    transport: http(),
  }).extend(publicActions)

  async function getReceipt(hash: Hex) {
    try {
      return await client.getTransactionReceipt({ hash })
    } catch (error) {
      if (error instanceof TransactionReceiptNotFoundError) return null
      throw error
    }
  }

  async function signMint(): Promise<SignedMint> {
    // Estimates gas, so this throws if the order can't be minted right now
    const request = await client.prepareTransactionRequest({
      to: breadContract.address,
      data: encodeFunctionData({
        ...breadContract,
        functionName: 'adminOrder',
        args: [account, tokenIds, tokenIds.map(() => BigInt(1))],
      }),
    })
    const raw = await client.signTransaction(request)

    return {
      raw,
      hash: keccak256(raw),
      nonce: request.nonce,
      signedAt: Date.now(),
    }
  }

  // Attempts are never overwritten, so overlapping deliveries always agree on which transaction to send
  async function getOrSignMint(attemptKey: string) {
    const existing = await redis.get<SignedMint>(attemptKey)
    if (existing) return existing

    const signed = await signMint()
    if (await redis.set(attemptKey, signed, { nx: true })) return signed

    const winner = await redis.get<SignedMint>(attemptKey)
    if (!winner) throw new Error(`Unable to read ${attemptKey}`)
    return winner
  }

  for (let attempt = 0; ; attempt++) {
    const mint = await getOrSignMint(`${key}:${attempt}`)

    // Read the nonce before the receipt, so that a used nonce without a receipt means another transaction used it
    const finalizedNonce = await client.getTransactionCount({
      address: client.account.address,
      blockTag: 'finalized',
    })
    let receipt = await getReceipt(mint.hash)

    if (receipt?.status !== 'success' && finalizedNonce > mint.nonce) {
      if (!receipt && Date.now() - mint.signedAt > MAX_AGE_WITHOUT_RECEIPT) {
        throw new Error(
          `Check by hand if ${mint.hash} minted card order ${sessionId}`
        )
      }

      // This transaction reverted or lost its nonce, so it can never mint
      continue
    }

    if (!receipt) {
      await client.sendRawTransaction({ serializedTransaction: mint.raw })
      receipt = await client.waitForTransactionReceipt({
        hash: mint.hash,
        checkReplacement: false,
        timeout: 15_000, // edge functions have to respond within 25 seconds
      })
    }

    if (receipt.status !== 'success') {
      throw new Error(`Mint ${mint.hash} for ${sessionId} reverted`)
    }

    await redis.set(`${key}:minted`, mint.hash)
    return
  }
}
