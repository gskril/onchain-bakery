import { breadContract } from 'shared/contracts'
import {
  decodeFunctionData,
  encodeFunctionResult,
  type Hex,
  keccak256,
  parseTransaction,
  toHex,
} from 'viem'

export const itemPrice = 10n ** 16n // 0.01 ETH
export const ethPrice = 2000

type Block = { nonce: number; hash?: Hex; status: Hex }

/**
 * In-memory stand-ins for Redis and the chain, served through `fetch`.
 * Nothing in the tests reaches the network.
 */
export const fake = {
  redis: new Map<string, string>(),
  credit: 0n,
  /** What happens to the next broadcast */
  nextBroadcast: 'mine' as 'mine' | 'lose-response' | 'revert' | 'drop',
  /** Transactions included onchain, one per nonce */
  mined: [] as Block[],
  finalizedNonce: 0,
  receiptsPruned: false,

  reset() {
    this.redis.clear()
    this.credit = 0n
    this.nextBroadcast = 'mine'
    this.mined = []
    this.finalizedNonce = 0
    this.receiptsPruned = false
  },

  /** Another transaction from the signer takes the next nonce */
  mineOther() {
    this.mined.push({ nonce: this.mined.length, status: '0x1' })
  },

  finalize() {
    this.finalizedNonce = this.mined.length
  },

  get mints() {
    return this.mined.filter((tx) => tx.hash && tx.status === '0x1').length
  },
}

function runRedis([command, key, value, ...options]: string[]) {
  const name = command.toLowerCase()

  if (name === 'get') return fake.redis.get(key) ?? null

  if (name === 'set') {
    const nx = options.some((option) => String(option).toLowerCase() === 'nx')
    if (nx && fake.redis.has(key)) return null
    fake.redis.set(key, String(value))
    return 'OK'
  }

  throw new Error(`Unexpected Redis command: ${command}`)
}

function redisResponse(command: string[], base64: boolean) {
  const result = runRedis(command)
  const encode = base64 && result !== null && result !== 'OK'
  return { result: encode ? Buffer.from(result).toString('base64') : result }
}

function call(data: Hex): Hex {
  const { functionName, args } = decodeFunctionData({
    abi: breadContract.abi,
    data,
  })

  if (functionName === 'price') {
    const total = itemPrice * BigInt(args[1].length)
    const creditUsed = fake.credit < total ? fake.credit : total
    return encodeFunctionResult({
      abi: breadContract.abi,
      functionName,
      result: [total - creditUsed, creditUsed],
    })
  }

  if (functionName === 'inventoryBatch') {
    return encodeFunctionResult({
      abi: breadContract.abi,
      functionName,
      result: args[0].map(() => ({ quantity: 5n, price: itemPrice })),
    })
  }

  throw new Error(`Unexpected call: ${functionName}`)
}

function broadcast(raw: Hex): Hex {
  const { nonce = 0 } = parseTransaction(raw)
  const hash = keccak256(raw)

  if (nonce < fake.mined.length) throw new Error('nonce too low')

  const outcome = fake.nextBroadcast
  fake.nextBroadcast = 'mine'

  if (outcome === 'drop') throw new Error('connection reset')

  fake.mined.push({
    nonce,
    hash,
    status: outcome === 'revert' ? '0x0' : '0x1',
  })

  if (outcome === 'lose-response') throw new Error('connection reset')
  return hash
}

// biome-ignore lint/suspicious/noExplicitAny: JSON-RPC params depend on the method
function runRpc(method: string, params: any[]): unknown {
  switch (method) {
    case 'eth_chainId':
      return toHex(8453)
    case 'eth_blockNumber':
      return toHex(100)
    case 'eth_getBlockByNumber':
      return { number: toHex(100), baseFeePerGas: toHex(1), transactions: [] }
    case 'eth_maxPriorityFeePerGas':
      return toHex(1)
    case 'eth_estimateGas':
      return toHex(200_000)
    case 'eth_getTransactionCount':
      return toHex(
        params[1] === 'finalized' ? fake.finalizedNonce : fake.mined.length
      )
    case 'eth_sendRawTransaction':
      return broadcast(params[0])
    case 'eth_getTransactionReceipt': {
      const tx = fake.mined.find((tx) => tx.hash === params[0])
      if (!tx || fake.receiptsPruned) return null
      return {
        transactionHash: tx.hash,
        blockNumber: toHex(100),
        status: tx.status,
        logs: [],
      }
    }
    case 'eth_call': {
      const isBread =
        params[0].to.toLowerCase() === breadContract.address.toLowerCase()
      // The only other contract is the ETH price oracle
      return isBread
        ? call(params[0].data)
        : toHex(10n ** 30n / BigInt(ethPrice), { size: 32 })
    }
    default:
      throw new Error(`Unexpected RPC method: ${method}`)
  }
}

globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input)
  const body = JSON.parse(String(init?.body))

  if (url.startsWith('https://redis.test')) {
    const base64 = new Headers(init?.headers).get('upstash-encoding') !== null
    return Response.json(
      url.endsWith('/pipeline')
        ? body.map((command: string[]) => redisResponse(command, base64))
        : redisResponse(body, base64)
    )
  }

  try {
    const result = runRpc(body.method, body.params)
    return Response.json({ jsonrpc: '2.0', id: body.id, result })
  } catch (error) {
    // -32000 is not retried by viem
    const { message } = error as Error
    return Response.json({
      jsonrpc: '2.0',
      id: body.id,
      error: { code: -32000, message },
    })
  }
}
