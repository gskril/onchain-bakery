import { useCallback } from 'react'
import { useConnect, useConnectors } from 'wagmi'

export function useCreateWallet() {
  const connectors = useConnectors()
  const { mutate: connect } = useConnect()

  const createWallet = useCallback(() => {
    // Base Account (formerly Coinbase Smart Wallet) creates a passkey-backed account in a popup
    const baseAccountConnector = connectors.find(
      (connector) => connector.id === 'baseAccount'
    )

    if (baseAccountConnector) {
      connect({ connector: baseAccountConnector })
    }
  }, [connectors, connect])

  return { createWallet }
}
