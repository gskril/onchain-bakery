import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { network } from 'hardhat'
import { type Address, encodeAbiParameters, keccak256, toHex } from 'viem'

const { viem, networkHelpers } = await network.create()
const { loadFixture } = networkHelpers
const publicClient = await viem.getPublicClient()

// These are not the real constructor arguments, just placeholders
// Hardhat throws an `Unknown account` error if we use the real addresses
// So these are all default addresses from `npx hardhat node`
const owner = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' // contract owner
const manager = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' // account with manager role
const signer = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC' // account with signer role
const customer = '0x90F79bf6EB2c4f870365E785982E1f101E93b906' // bakery customer

const MANAGER_ROLE = keccak256(toHex('MANAGER_ROLE'))
const SIGNER_ROLE = keccak256(toHex('SIGNER_ROLE'))

const deploy = async () => {
  const breadContract = await viem.deployContract('Bread', [
    owner, // _owner
    manager, // _manager
    signer, // _signer
    '0x0000000000000000000000000000000000000000', // _proofOfBread
    'https://goodbread.nyc/api/metadata/bread/{id}', // _uri
  ])

  return { breadContract }
}

const signOrder = async ({
  relativeTimestamp = 0,
  customer,
  claimId,
}: {
  relativeTimestamp: number
  customer?: Address
  claimId?: string
}) => {
  const messageToSign = encodeAbiParameters(
    [
      { name: 'buyer', type: 'address' },
      { name: 'claimId', type: 'bytes32' },
      { name: 'expiration', type: 'uint256' },
    ],
    [
      customer || signer,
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

describe('Bread.sol tests', () => {
  it('should let owner increase inventory, and disallow non-owners', async () => {
    const { breadContract } = await loadFixture(deploy)
    const [quantityBefore] = await breadContract.read.inventory([1n])
    assert.equal(quantityBefore, 0n)

    // Owner increases inventory
    await breadContract.write.updateInventory([[1n], [1n], [1000n]], {
      account: signer,
    })

    // Non-owner tries to increase inventory
    const strangerUpdateInventoryCall = breadContract.write.updateInventory(
      [[1n], [1n], [1000n]],
      {
        account: customer,
      }
    )

    // Non-owner should not be able to increase inventory
    await viem.assertions.revertWithCustomErrorWithArgs(
      strangerUpdateInventoryCall,
      breadContract,
      'AccessControlUnauthorizedAccount',
      [customer, SIGNER_ROLE]
    )

    const [quantityAfter] = await breadContract.read.inventory([1n])
    assert.equal(quantityAfter, 1n)
  })

  it('should revert when minting with no inventory', async () => {
    const { breadContract } = await loadFixture(deploy)

    const adminOrderCall = breadContract.write.adminOrder(
      [signer, [1n], [1n]],
      { account: signer }
    )

    await viem.assertions.revert(adminOrderCall)
  })

  it('should mint with sufficient funds', async () => {
    const { breadContract } = await loadFixture(deploy)
    await breadContract.write.updateInventory([[1n], [1n], [1000n]], {
      account: signer,
    })

    const { encodedMessageAndData } = await signOrder({
      relativeTimestamp: 10,
      customer,
    })

    const buyBreadCall = breadContract.write.buyBread(
      [customer, [1n], [1n], encodedMessageAndData],
      {
        account: customer,
        value: 1000n,
      }
    )

    await buyBreadCall

    const balanceOf = await breadContract.read.balanceOf([customer, 1n])
    assert.equal(balanceOf, 1n)
  })

  it('should revert when mint with insufficient funds', async () => {
    const { breadContract } = await loadFixture(deploy)
    await breadContract.write.updateInventory([[1n], [1n], [1000n]], {
      account: signer,
    })

    const { encodedMessageAndData } = await signOrder({
      relativeTimestamp: 10,
      customer,
    })

    const buyBreadCall = breadContract.write.buyBread(
      [customer, [1n], [1n], encodedMessageAndData],
      {
        account: customer,
        value: 999n,
      }
    )

    await viem.assertions.revertWithCustomError(
      buyBreadCall,
      breadContract,
      'InsufficientValue'
    )
  })

  it('should return true for canOrder() when signature is valid', async () => {
    const { breadContract } = await loadFixture(deploy)
    const { encodedMessageAndData } = await signOrder({
      relativeTimestamp: 10,
      customer,
    })

    const canOrder = await breadContract.read.canOrder([
      customer,
      encodedMessageAndData,
    ])

    assert.equal(canOrder, true)
  })

  it('should return false for canOrder() when signature is invalid/expired', async () => {
    const { breadContract } = await loadFixture(deploy)
    const { encodedMessageAndData } = await signOrder({
      relativeTimestamp: -10,
      customer,
    })

    const canOrder = await breadContract.read.canOrder([
      customer,
      encodedMessageAndData,
    ])

    assert.equal(canOrder, false)
  })

  it('should get discount from credit', async () => {
    const { breadContract } = await loadFixture(deploy)
    await breadContract.write.updateInventory([[1n], [1n], [1000n]], {
      account: signer,
    })

    const [beforePrice] = await breadContract.read.price([customer, [1n], [1n]])
    assert.equal(beforePrice, 1000n)

    await breadContract.write.addCredit([customer, 10000000n], {
      account: signer,
    })

    const [afterPrice] = await breadContract.read.price([customer, [1n], [1n]])
    assert.equal(afterPrice, 0n)
  })

  it('should get credit from overpaying', async () => {
    const { breadContract } = await loadFixture(deploy)
    await breadContract.write.updateInventory([[1n], [1n], [1000n]], {
      account: signer,
    })

    const { encodedMessageAndData } = await signOrder({ relativeTimestamp: 10 })

    await breadContract.write.buyBread(
      [signer, [1n], [1n], encodedMessageAndData],
      {
        value: 2000n,
      }
    )

    const credit = await breadContract.read.credit([signer])
    assert.equal(credit, 1000n)
  })

  it('should reduce credit after using it, and avoid an infinite bread glitch', async () => {
    const { breadContract } = await loadFixture(deploy)
    const { encodedMessageAndData } = await signOrder({
      relativeTimestamp: 10,
      customer,
    })

    // List token ID 1 with a quantity of 5 and a price of 1000 wei
    await breadContract.write.updateInventory([[1n], [5n], [1000n]], {
      account: signer,
    })

    // Add 2000 wei credit
    await breadContract.write.addCredit([customer, 2000n], { account: signer })

    const creditBefore = await breadContract.read.credit([customer])
    assert.equal(creditBefore, 2000n)

    // Get the price of an order to buy all 5 breads
    const [price, discount] = await breadContract.read.price([
      customer,
      [1n],
      [5n],
    ])

    // Expect the price to be 3000 wei and the discount to be 2000 wei
    assert.equal(price, 3000n)
    assert.equal(discount, 2000n)

    // Place an order for the quoted price after discount
    await breadContract.write.buyBread(
      [customer, [1n], [5n], encodedMessageAndData],
      { account: customer, value: price }
    )

    // Credit should be reduced to 0 since it was all used
    const creditAfter = await breadContract.read.credit([customer])
    assert.equal(creditAfter, 0n)
  })

  it('should revoke a token', async () => {
    const { breadContract } = await loadFixture(deploy)

    const { encodedMessageAndData } = await signOrder({
      relativeTimestamp: 10,
      customer,
    })

    await breadContract.write.updateInventory([[1n], [1n], [0n]], {
      account: signer,
    })

    await breadContract.write.buyBread(
      [customer, [1n], [1n], encodedMessageAndData],
      { account: customer }
    )

    const balanceOfBefore = await breadContract.read.balanceOf([customer, 1n])
    assert.equal(balanceOfBefore, 1n)

    await breadContract.write.revokeOrder([customer, 1n, 1n], {
      account: signer,
    })

    const balanceOfAfter = await breadContract.read.balanceOf([customer, 1n])
    assert.equal(balanceOfAfter, 0n)
  })

  it('should let owner withdraw ETH and block non-owners', async () => {
    const { breadContract } = await loadFixture(deploy)
    const price = 100000000000000n
    await breadContract.write.updateInventory([[1n], [1n], [price]], {
      account: signer,
    })

    const { encodedMessageAndData } = await signOrder({
      relativeTimestamp: 10,
      customer,
    })

    // customer orders a bread
    await breadContract.write.buyBread(
      [customer, [1n], [1n], encodedMessageAndData],
      {
        value: price,
        account: customer,
      }
    )

    // Check the balance of the owner
    const beforeBalance = await publicClient.getBalance({
      address: manager,
    })

    // Check the balance of the contract
    const contractBalance = await publicClient.getBalance({
      address: breadContract.address,
    })

    // The contract should have collected the price of the bread
    assert.equal(contractBalance, price)

    // Have the customer attempt to withdraw the funds
    const withdrawCall = breadContract.write.withdraw([customer, price], {
      account: customer,
    })

    // The customer should not be able to withdraw the funds
    await viem.assertions.revertWithCustomErrorWithArgs(
      withdrawCall,
      breadContract,
      'AccessControlUnauthorizedAccount',
      [customer, MANAGER_ROLE]
    )

    // Withdraw the funds to the owner
    await breadContract.write.withdraw([manager, price], { account: manager })

    // Check the balance of the owner after the withdrawal
    const afterBalance = await publicClient.getBalance({
      address: manager,
    })

    // The owner should have more funds after the withdrawal
    // It's not exactly the price of the bread because of gas fees
    assert.ok(afterBalance > beforeBalance)
  })

  it('should return the inventory in a batch', async () => {
    const { breadContract } = await loadFixture(deploy)
    await breadContract.write.updateInventory(
      [
        [1n, 2n, 3n],
        [1n, 1n, 1n],
        [1000n, 1000n, 1000n],
      ],
      { account: signer }
    )

    const batchInventory = await breadContract.read.inventoryBatch([
      [1n, 2n, 3n],
    ])

    assert.deepEqual(batchInventory, [
      { quantity: 1n, price: 1000n },
      { quantity: 1n, price: 1000n },
      { quantity: 1n, price: 1000n },
    ])
  })

  it('should revert when inventory update has mismatched lengths', async () => {
    const { breadContract } = await loadFixture(deploy)

    const updateInventoryCall = breadContract.write.updateInventory(
      [[1n], [1n, 2n], [1000n]],
      {
        account: signer,
      }
    )

    await viem.assertions.revertWithCustomError(
      updateInventoryCall,
      breadContract,
      'InvalidInput'
    )
  })

  it('should mint multiple NFTs', async () => {
    const { breadContract } = await loadFixture(deploy)

    await breadContract.write.updateInventory(
      [
        [1n, 2n],
        [1n, 1n],
        [1000n, 1000n],
      ],
      {
        account: signer,
      }
    )

    const { encodedMessageAndData } = await signOrder({
      relativeTimestamp: 10,
      customer,
    })

    const buyBreadsCall = breadContract.write.buyBread(
      [customer, [1n, 2n], [1n, 1n], encodedMessageAndData],
      {
        value: 2000n,
        account: customer,
      }
    )

    await buyBreadsCall

    const balanceOf = await breadContract.read.balanceOfBatch([
      [customer, customer],
      [1n, 2n],
    ])

    assert.deepEqual(balanceOf, [1n, 1n])
  })

  it('should revert when trying to use the same claimId twice', async () => {
    const { breadContract } = await loadFixture(deploy)
    await breadContract.write.updateInventory([[1n], [2n], [1000n]], {
      account: signer,
    })

    const { encodedMessageAndData } = await signOrder({
      relativeTimestamp: 10,
      customer,
    })

    const breadBuyCall = breadContract.write.buyBread(
      [customer, [1n], [1n], encodedMessageAndData],
      {
        value: 1000n,
        account: customer,
      }
    )

    await breadBuyCall

    const buyBreadCall2 = breadContract.write.buyBread(
      [customer, [1n], [1n], encodedMessageAndData],
      {
        value: 1000n,
        account: customer,
      }
    )

    await viem.assertions.revertWithCustomError(
      buyBreadCall2,
      breadContract,
      'Unauthorized'
    )

    const balanceOf = await breadContract.read.balanceOf([customer, 1n])
    assert.equal(balanceOf, 1n)
  })

  it('should let the DEFAULT_ADMIN_ROLE update other roles', async () => {
    const { breadContract } = await loadFixture(deploy)
    const DEFAULT_ADMIN_ROLE = await breadContract.read.DEFAULT_ADMIN_ROLE()

    const roleAdmin = await breadContract.read.getRoleAdmin([MANAGER_ROLE])
    assert.equal(roleAdmin, DEFAULT_ADMIN_ROLE)

    const isOwnerDefaultAdmin = await breadContract.read.hasRole([
      DEFAULT_ADMIN_ROLE,
      owner,
    ])

    assert.equal(isOwnerDefaultAdmin, true)

    // Have a random customer try to update the manager role
    const invalidUpdateRoleCall = breadContract.write.grantRole(
      [MANAGER_ROLE, customer],
      { account: customer }
    )

    await viem.assertions.revertWithCustomErrorWithArgs(
      invalidUpdateRoleCall,
      breadContract,
      'AccessControlUnauthorizedAccount',
      [customer, DEFAULT_ADMIN_ROLE]
    )

    // Have the owner update the manager role
    const updateRoleCall = breadContract.write.grantRole(
      [MANAGER_ROLE, customer],
      {
        account: owner,
      }
    )

    await updateRoleCall

    const isNewAddressManager = await breadContract.read.hasRole([
      MANAGER_ROLE,
      customer,
    ])
    assert.equal(isNewAddressManager, true)
  })
})
