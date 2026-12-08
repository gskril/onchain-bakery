import hardhatNetworkHelpers from '@nomicfoundation/hardhat-network-helpers'
import hardhatNodeTestRunner from '@nomicfoundation/hardhat-node-test-runner'
import hardhatVerify from '@nomicfoundation/hardhat-verify'
import hardhatViem from '@nomicfoundation/hardhat-viem'
import hardhatViemAssertions from '@nomicfoundation/hardhat-viem-assertions'
import 'dotenv/config'
import { defineConfig } from 'hardhat/config'

const { DEPLOYER_KEY, ETHERSCAN_API_KEY, BASESCAN_API_KEY } = process.env

// Keys are only required for deploying and verifying, so local compiling and testing work without a .env file
const accounts = DEPLOYER_KEY ? [DEPLOYER_KEY] : []

export default defineConfig({
  plugins: [
    hardhatViem,
    hardhatViemAssertions,
    hardhatNetworkHelpers,
    hardhatNodeTestRunner,
    hardhatVerify,
  ],
  networks: {
    base: {
      type: 'http',
      chainType: 'op',
      url: 'https://mainnet.base.org',
      accounts,
    },
    baseSepolia: {
      type: 'http',
      chainType: 'op',
      url: 'https://sepolia.base.org',
      accounts,
    },
  },
  solidity: {
    version: '0.8.21',
    settings: {
      optimizer: {
        enabled: true,
        runs: 100000,
      },
    },
  },
  verify: {
    etherscan: {
      // Etherscan's V2 API uses one key for every chain, including Base. BASESCAN_API_KEY is still read so existing .env files keep working
      apiKey: ETHERSCAN_API_KEY ?? BASESCAN_API_KEY ?? '',
    },
  },
  paths: {
    sources: './src',
  },
})
