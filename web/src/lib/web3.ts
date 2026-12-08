import { createConfig, http } from 'wagmi'
import { base, baseSepolia, mainnet } from 'wagmi/chains'
import { baseAccount, injected, walletConnect } from 'wagmi/connectors'

const WALLETCONNECT_ID = process.env.NEXT_PUBLIC_WALLETCONNECT_ID

if (!WALLETCONNECT_ID) {
  throw new Error('Missing NEXT_PUBLIC_WALLETCONNECT_ID')
}

const appName = 'Good Bread by Greg'

const chains = [base, mainnet, baseSepolia] as const

// WalletConnect's provider needs browser storage (IndexedDB), so it's only set up in the browser, not during prerendering
const walletConnectConnector =
  typeof window === 'undefined'
    ? []
    : [
        walletConnect({
          projectId: WALLETCONNECT_ID,
          metadata: {
            name: appName,
            description: 'Made with love, built on Ethereum.',
            url: window.location.origin,
            icons: [`${window.location.origin}/icon.svg`],
          },
        }),
      ]

export const wagmiConfig = createConfig({
  chains,
  // Browser extension wallets are discovered through EIP-6963 (`multiInjectedProviderDiscovery`, on by default).
  // The plain `injected` connector is a fallback for wallets that only set `window.ethereum`, and the connect modal hides it when EIP-6963 wallets are found.
  connectors: [
    baseAccount({ appName, preference: { telemetry: false } }),
    ...walletConnectConnector,
    injected(),
  ],
  transports: {
    [base.id]: http(
      process.env.NEXT_PUBLIC_BASE_RPC ?? 'https://base-rpc.publicnode.com'
    ),
    [mainnet.id]: http(
      process.env.NEXT_PUBLIC_MAINNET_RPC ??
        'https://ethereum-rpc.publicnode.com'
    ),
    [baseSepolia.id]: http(
      process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC ??
        'https://base-sepolia-rpc.publicnode.com'
    ),
  },
})
