import { useQuery } from '@tanstack/react-query'
import { type Address, createPublicClient, http } from 'viem'
import { normalize } from 'viem/ens'
import { useConnection } from 'wagmi'
import { mainnet, sepolia } from 'wagmi/chains'

// Separate from the wagmi config so ENS works no matter which chains the app
// supports, or which chain the wallet is on
const ensClients = {
  [mainnet.id]: createPublicClient({
    chain: mainnet,
    transport: http(
      process.env.NEXT_PUBLIC_MAINNET_RPC ??
        'https://ethereum-rpc.publicnode.com'
    ),
  }),
  [sepolia.id]: createPublicClient({ chain: sepolia, transport: http() }),
}

/** Sepolia when the wallet is on Sepolia, otherwise mainnet */
export function getEnsChainId(chainId: number | undefined) {
  return chainId === sepolia.id ? sepolia.id : mainnet.id
}

/**
 * Primary ENS name and avatar for an address, read from Sepolia when the
 * connected wallet is on Sepolia and from mainnet otherwise
 */
export function usePrimaryName(address: Address | undefined) {
  const { chainId } = useConnection()
  const ensChainId = getEnsChainId(chainId)

  const { data } = useQuery({
    queryKey: ['primary-name', ensChainId, address],
    queryFn: async () => {
      const client = ensClients[ensChainId]
      const name = address ? await client.getEnsName({ address }) : null
      if (!name) return { name: undefined, avatar: undefined }

      let avatar: string | undefined
      try {
        avatar =
          (await client.getEnsAvatar({ name: normalize(name) })) ?? undefined
      } catch {
        // No avatar, or a name that doesn't normalize
      }
      return { name, avatar }
    },
    enabled: !!address,
    retry: false,
    staleTime: 1000 * 60 * 60,
  })

  return { name: data?.name, avatar: data?.avatar }
}
