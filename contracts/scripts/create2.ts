import { parseAbi } from 'viem'

// https://github.com/pcaversaccio/create2deployer
export const create2Factory = {
  address: '0x13b0D85CcB8bf860b6b79AF3029fCA081AE9beF2',
  abi: parseAbi([
    'function deploy(uint256 value, bytes32 salt, bytes memory code) public',
  ]),
} as const
