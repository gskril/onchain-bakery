import { type NextRequest, NextResponse } from 'next/server'
import { fromHex } from 'viem/utils'

import { products } from '@/lib/products'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  let idBigint: bigint
  const { id } = await params

  if (id.match(/^\d+$/)) {
    idBigint = BigInt(id)
  } else {
    idBigint = fromHex(`0x${id}`, 'bigint')
  }

  const product = products.find((product) => product.id === idBigint)

  if (!product) {
    return NextResponse.json({ error: 'Product not found' }, { status: 404 })
  }

  const DOMAIN = new URL(process.env.DOMAIN || 'http://localhost:3000').origin

  const metadata = {
    name: product.name,
    image: `${DOMAIN}/api/metadata/bread/${idBigint.toString()}/image`,
    description: product.description,
  }

  return NextResponse.json(metadata)
}
