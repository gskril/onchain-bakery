import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { network } from 'hardhat'
import { type Address, encodeAbiParameters, toHex } from 'viem'

const { viem, networkHelpers } = await network.create()
const { loadFixture } = networkHelpers
const publicClient = await viem.getPublicClient()

// These are not the real constructor arguments, just placeholders
// Hardhat throws an `Unknown account` error if we use the real addresses
// So these are all default addresses from `npx hardhat node`
const owner = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266'
const signer = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC'
const minter = '0x90F79bf6EB2c4f870365E785982E1f101E93b906'

const deploy = async () => {
  const proofOfBread = await viem.deployContract('ProofOfBread', [
    owner, // _owner
    signer, // _signer
    '0x0000000000000000000000000000000000000000', // _bread
    'https://goodbread.nyc/api/metadata/proof-of-bread/{id}', // _uri
  ])

  return { proofOfBread }
}

const signOrder = async ({
  relativeTimestamp = 0,
  minter,
  claimId,
}: {
  relativeTimestamp: number
  minter?: Address
  claimId?: string
}) => {
  const messageToSign = encodeAbiParameters(
    [
      { name: 'minter', type: 'address' },
      { name: 'claimId', type: 'bytes32' },
      { name: 'expiration', type: 'uint256' },
    ],
    [
      minter || signer,
      toHex(claimId || 'hi', { size: 32 }),
      BigInt(Math.floor(Date.now() / 1000) + relativeTimestamp),
    ]
  )

  const viemClient = await viem.getWalletClient(signer)

  const signedMessage = await viemClient.signMessage({
    message: { raw: messageToSign },
  })

  const encodedMessageAndData = encodeAbiParameters(
    [
      { name: 'message', type: 'bytes' },
      { name: 'signature', type: 'bytes' },
    ],
    [messageToSign, signedMessage]
  )

  return { messageToSign, signedMessage, encodedMessageAndData }
}

describe('ProofOfBread.sol tests', () => {
  it('should return true for canMint() when signature is valid', async () => {
    const { proofOfBread } = await loadFixture(deploy)
    const { encodedMessageAndData } = await signOrder({
      relativeTimestamp: 10,
      minter,
    })

    const canOrder = await proofOfBread.read.canMint([
      minter,
      encodedMessageAndData,
    ])

    assert.equal(canOrder, true)
  })

  it('should return false for canMint() when signature is invalid/expired', async () => {
    const { proofOfBread } = await loadFixture(deploy)
    const { encodedMessageAndData } = await signOrder({
      relativeTimestamp: -10,
      minter,
    })

    const canOrder = await proofOfBread.read.canMint([
      minter,
      encodedMessageAndData,
    ])

    assert.equal(canOrder, false)
  })

  it('should let the owner revoke a token', async () => {
    const { proofOfBread } = await loadFixture(deploy)

    const { encodedMessageAndData } = await signOrder({
      relativeTimestamp: 10,
      minter,
    })

    await proofOfBread.write.collectBread([minter, 1n, encodedMessageAndData], {
      account: minter,
    })

    const balanceOfBefore = await proofOfBread.read.balanceOf([minter, 1n])
    assert.equal(balanceOfBefore, 1n)

    await proofOfBread.write.revokeBread([[minter], [1n], [1n]], {
      account: owner,
    })

    const balanceOfAfter = await proofOfBread.read.balanceOf([minter, 1n])
    assert.equal(balanceOfAfter, 0n)
  })

  it('should let the signer revoke a token but not a random account', async () => {
    const { proofOfBread } = await loadFixture(deploy)

    const { encodedMessageAndData } = await signOrder({
      relativeTimestamp: 10,
      minter,
    })

    await proofOfBread.write.collectBread([minter, 1n, encodedMessageAndData], {
      account: minter,
    })

    const balanceOfBefore = await proofOfBread.read.balanceOf([minter, 1n])
    assert.equal(balanceOfBefore, 1n)

    const badRevokeCall = proofOfBread.write.revokeBread(
      [[minter], [1n], [1n]],
      {
        account: minter,
      }
    )

    await viem.assertions.revertWithCustomError(
      badRevokeCall,
      proofOfBread,
      'Unauthorized'
    )

    await proofOfBread.write.revokeBread([[minter], [1n], [1n]], {
      account: signer,
    })

    const balanceOfAfter = await proofOfBread.read.balanceOf([minter, 1n])
    assert.equal(balanceOfAfter, 0n)
  })

  it('should let the owner withdraw ETH and block non-owners', async () => {
    const { proofOfBread } = await loadFixture(deploy)
    const price = 100000000000000n

    const { encodedMessageAndData } = await signOrder({
      relativeTimestamp: 10,
      minter,
    })

    // Mints NFT with a tip
    await proofOfBread.write.collectBread([minter, 1n, encodedMessageAndData], {
      value: price,
      account: minter,
    })

    const beforeBalance = await publicClient.getBalance({
      address: owner,
    })

    // Check the balance of the contract
    const contractBalance = await publicClient.getBalance({
      address: proofOfBread.address,
    })

    // The contract should have collected the tip amount
    assert.equal(contractBalance, price)

    // Have the minter attempt to withdraw the funds
    const withdrawCall = proofOfBread.write.withdraw([minter, price], {
      account: minter,
    })

    // The minter should not be able to withdraw the funds
    await viem.assertions.revertWithCustomErrorWithArgs(
      withdrawCall,
      proofOfBread,
      'OwnableUnauthorizedAccount',
      [minter]
    )

    // Withdraw the funds to the owner
    await proofOfBread.write.withdraw([owner, price], { account: owner })

    // Check the balance of the owner after the withdrawal
    const afterBalance = await publicClient.getBalance({
      address: owner,
    })

    // The owner should have more funds after the withdrawal
    // It's not exactly the price of the bread because of gas fees
    assert.ok(afterBalance > beforeBalance)
  })

  it('should revert when trying to use the same claimId twice', async () => {
    const { proofOfBread } = await loadFixture(deploy)

    const { encodedMessageAndData } = await signOrder({
      relativeTimestamp: 10,
      minter,
    })

    const collectBreadCall = proofOfBread.write.collectBread(
      [minter, 1n, encodedMessageAndData],
      {
        account: minter,
      }
    )

    await collectBreadCall

    const collectBreadCall2 = proofOfBread.write.collectBread(
      [minter, 1n, encodedMessageAndData],
      {
        account: minter,
      }
    )

    await viem.assertions.revertWithCustomError(
      collectBreadCall2,
      proofOfBread,
      'Unauthorized'
    )

    const balanceOf = await proofOfBread.read.balanceOf([minter, 1n])
    assert.equal(balanceOf, 1n)
  })
})
