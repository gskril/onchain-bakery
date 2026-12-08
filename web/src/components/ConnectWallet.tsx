'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { Connector } from 'wagmi'
import {
  useConnect,
  useConnection,
  useConnectors,
  useDisconnect,
  useEnsAvatar,
  useEnsName,
  useSwitchChain,
} from 'wagmi'

import { Button } from '@/components/Button'
import { Spinner } from '@/components/Spinner'
import { primaryChain } from '@/lib/constants'
import { cn, truncateAddress } from '@/lib/utils'

type ConnectWalletContextValue = {
  openConnectModal: () => void
  openAccountModal: () => void
}

const ConnectWalletContext = createContext<ConnectWalletContextValue | null>(
  null
)

function useConnectWalletContext() {
  const context = useContext(ConnectWalletContext)

  if (!context) {
    throw new Error('Wrap the app in <ConnectWalletProvider>')
  }

  return context
}

export function useConnectModal() {
  const { openConnectModal } = useConnectWalletContext()
  return { openConnectModal }
}

export function useAccountModal() {
  const { openAccountModal } = useConnectWalletContext()
  return { openAccountModal }
}

export function ConnectWalletProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const [openModal, setOpenModal] = useState<'connect' | 'account' | null>(null)

  const close = useCallback(() => setOpenModal(null), [])

  const value = useMemo(
    () => ({
      openConnectModal: () => setOpenModal('connect'),
      openAccountModal: () => setOpenModal('account'),
    }),
    []
  )

  return (
    <ConnectWalletContext.Provider value={value}>
      {children}
      <ConnectModal open={openModal === 'connect'} onClose={close} />
      <AccountModal open={openModal === 'account'} onClose={close} />
    </ConnectWalletContext.Provider>
  )
}

/**
 * Drop-in replacement for RainbowKit's `<ConnectButton />`.
 */
export function ConnectButton() {
  const { address, chainId, isConnected } = useConnection()
  const { openConnectModal } = useConnectModal()
  const switchChain = useSwitchChain()

  const [isMounted, setIsMounted] = useState(false)
  useEffect(() => setIsMounted(true), [])

  if (!isMounted) return null

  if (!isConnected || !address) {
    return (
      <Button variant="filled" onClick={openConnectModal}>
        Connect Wallet
      </Button>
    )
  }

  if (chainId !== primaryChain.id) {
    return (
      <Button
        onClick={() => switchChain.mutate({ chainId: primaryChain.id })}
        loading={switchChain.isPending}
      >
        Wrong network
      </Button>
    )
  }

  return <WalletProfile address={address} />
}

export function WalletProfile({
  address,
  className,
}: { address?: `0x${string}` } & React.HTMLAttributes<HTMLButtonElement>) {
  const { openAccountModal } = useAccountModal()
  const { ensName, ensAvatar } = useEnsProfile(address)

  const [isMounted, setIsMounted] = useState(false)
  useEffect(() => setIsMounted(true), [])

  if (!isMounted || !address) return null

  return (
    <button
      type="button"
      className={cn([
        'bg-brand-background-secondary border-brand-primary flex w-fit items-center gap-2 rounded-full border p-1 pr-4 shadow transition-all hover:-translate-y-[1px]',
        className,
      ])}
      onClick={openAccountModal}
    >
      <img
        src={ensAvatar || '/misc/default-avatar.svg'}
        alt=""
        className="border-brand-primary h-8 w-8 rounded-full border object-cover"
      />
      <span className="font-pangram font-semibold">
        {ensName || truncateAddress(address)}
      </span>
    </button>
  )
}

function useEnsProfile(address?: `0x${string}`) {
  const { data: ensName } = useEnsName({ address, chainId: 1 })

  const { data: ensAvatar } = useEnsAvatar({
    name: ensName || undefined,
    chainId: 1,
  })

  return { ensName, ensAvatar }
}

function Dialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)

  // A modal <dialog> traps focus, closes on Escape and gives focus back to the opener when it closes
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return

    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      // Clicks on the backdrop land on the <dialog> element itself, clicks on the content land on its children
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      className="bg-brand-background-primary text-brand-primary m-auto w-[92%] max-w-sm rounded-lg p-0 shadow-lg backdrop:bg-black/50"
    >
      {/* Content only renders while open, so it never differs between the server and client render */}
      {open && (
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-pangram text-xl font-extrabold">{title}</h2>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="hover:bg-brand-accent-purple flex h-8 w-8 items-center justify-center rounded-full"
            >
              <svg
                viewBox="0 0 16 16"
                className="h-4 w-4"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="M3 3l10 10M13 3L3 13" />
              </svg>
            </button>
          </div>

          {children}
        </div>
      )}
    </dialog>
  )
}

function ConnectModal({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const connectors = useConnectors()
  const connect = useConnect({ mutation: { onSuccess: onClose } })
  const { reset } = connect

  // Clear the previous attempt's error each time the modal opens
  useEffect(() => {
    if (open) reset()
  }, [open, reset])

  const visibleConnectors = useMemo(
    () => sortConnectors(connectors),
    [connectors]
  )

  const pendingConnector = connect.isPending
    ? connect.variables?.connector
    : undefined

  return (
    <Dialog open={open} onClose={onClose} title="Connect a wallet">
      <ul className="flex flex-col gap-2">
        {visibleConnectors.map((connector) => {
          const isPending =
            !!pendingConnector &&
            'uid' in pendingConnector &&
            pendingConnector.uid === connector.uid

          return (
            <li key={connector.uid}>
              <button
                type="button"
                disabled={connect.isPending}
                onClick={() => {
                  // WalletConnect opens its own QR code modal, which can't be used while this modal is open
                  if (connector.type === 'walletConnect') onClose()
                  connect.mutate({ connector })
                }}
                className="border-brand-primary hover:bg-brand-background-secondary flex w-full items-center gap-3 rounded-lg border bg-white/40 px-3 py-2 text-left font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
              >
                <img
                  src={connectorIcon(connector)}
                  alt=""
                  className="h-8 w-8 rounded-md"
                />
                <span className="grow">{connectorName(connector)}</span>
                {isPending && <Spinner />}
              </button>
            </li>
          )
        })}
      </ul>

      {connect.isPending && (
        <p className="text-center text-sm">
          Confirm the request in your wallet
        </p>
      )}

      {connect.error && (
        <p role="alert" className="text-brand-accent-orange text-sm">
          {'shortMessage' in connect.error && connect.error.shortMessage
            ? connect.error.shortMessage
            : connect.error.message}
        </p>
      )}
    </Dialog>
  )
}

function AccountModal({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const { address, chainId, connector } = useConnection()
  const { ensName, ensAvatar } = useEnsProfile(address)
  const disconnect = useDisconnect()
  const switchChain = useSwitchChain()
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timeout = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timeout)
  }, [copied])

  // Close the modal if the wallet disconnects while it's open
  useEffect(() => {
    if (open && !address) onClose()
  }, [open, address, onClose])

  return (
    <Dialog open={open} onClose={onClose} title="Wallet">
      {address && (
        <>
          <div className="flex flex-col items-center gap-2 text-center">
            <img
              src={ensAvatar || '/misc/default-avatar.svg'}
              alt=""
              className="border-brand-primary h-16 w-16 rounded-full border object-cover"
            />
            <span className="font-pangram text-lg font-semibold break-all">
              {ensName || truncateAddress(address)}
            </span>
            {connector && (
              <span className="text-sm opacity-70">
                Connected with {connectorName(connector)}
              </span>
            )}
          </div>

          {chainId !== primaryChain.id && (
            <Button
              variant="filled"
              className="w-full"
              onClick={() => switchChain.mutate({ chainId: primaryChain.id })}
              loading={switchChain.isPending}
            >
              Switch to {primaryChain.name}
            </Button>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Button
              className="w-full text-base"
              onClick={async () => {
                await navigator.clipboard.writeText(address)
                setCopied(true)
              }}
            >
              {copied ? 'Copied!' : 'Copy address'}
            </Button>

            <Button
              className="w-full text-base"
              onClick={() =>
                disconnect.mutate(undefined, { onSuccess: onClose })
              }
            >
              Disconnect
            </Button>
          </div>
        </>
      )}
    </Dialog>
  )
}

/**
 * Wallets discovered through EIP-6963 come first, then the app's own connectors.
 * The generic `injected` connector only shows up when no EIP-6963 wallet was found but `window.ethereum` exists.
 */
function sortConnectors(connectors: readonly Connector[]) {
  const discovered = connectors.filter(
    (c) => c.type === 'injected' && c.id !== 'injected'
  )

  const hasLegacyInjected =
    typeof window !== 'undefined' &&
    !!(window as { ethereum?: unknown }).ethereum

  return connectors
    .filter((c) => {
      if (c.id === 'injected') {
        return discovered.length === 0 && hasLegacyInjected
      }
      return true
    })
    .sort((a, b) => rank(a) - rank(b))
}

function rank(connector: Connector) {
  if (connector.type === 'injected') return 0
  if (connector.id === 'baseAccount') return 1
  return 2
}

function connectorName(connector: Connector) {
  if (connector.id === 'injected') return 'Browser Wallet'
  return connector.name
}

// Base Account and WalletConnect don't ship icons with their connectors
const BASE_ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#0000FF"/></svg>'
)}`

const WALLETCONNECT_ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#3396FF"/><path d="M9.6 12.4c3.5-3.4 9.3-3.4 12.8 0l.4.4a.4.4 0 0 1 0 .6l-1.5 1.4a.2.2 0 0 1-.3 0l-.6-.6a6.4 6.4 0 0 0-8.8 0l-.6.6a.2.2 0 0 1-.3 0L9.2 13.4a.4.4 0 0 1 0-.6l.4-.4Zm15.8 2.9 1.3 1.3a.4.4 0 0 1 0 .6l-6 5.8a.5.5 0 0 1-.6 0L16 18.9a.1.1 0 0 0-.2 0l-4.2 4.1a.5.5 0 0 1-.6 0l-6-5.8a.4.4 0 0 1 0-.6l1.3-1.3a.5.5 0 0 1 .6 0l4.2 4.1c.1.1.2.1.2 0l4.2-4.1a.5.5 0 0 1 .6 0l4.2 4.1c.1.1.2.1.2 0l4.2-4.1a.5.5 0 0 1 .7 0Z" fill="#fff"/></svg>'
)}`

const WALLET_ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#0033E6"/><rect x="7" y="10" width="18" height="13" rx="2" fill="none" stroke="#FFF6EA" stroke-width="2"/><circle cx="21" cy="16.5" r="1.5" fill="#FFF6EA"/></svg>'
)}`

function connectorIcon(connector: Connector) {
  if (connector.icon) return connector.icon
  if (connector.id === 'baseAccount') return BASE_ICON
  if (connector.id === 'walletConnect') return WALLETCONNECT_ICON
  return WALLET_ICON
}
