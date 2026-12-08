import { network } from 'hardhat'

export async function getDeployerClients() {
  const connection = await network.getOrCreate()
  const publicClient = await connection.viem.getPublicClient()
  const [walletClient] = await connection.viem.getWalletClients()

  if (!walletClient) {
    throw new Error(
      `No deployer account for network "${connection.networkName}". Set DEPLOYER_KEY in contracts/.env`
    )
  }

  return { publicClient, walletClient }
}
