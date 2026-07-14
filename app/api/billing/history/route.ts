export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { getUser } from '@/lib/auth-helper'
import { sql } from '@/lib/db'

export async function GET(req: NextRequest) {
  try {
    const dbUser = await getUser(req)
    if (!dbUser) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })

    const rows = await sql`
      SELECT id, tier, amount_usd, network, status, comment, created_at
      FROM payments
      WHERE user_id = ${dbUser.id}
      ORDER BY created_at DESC
      LIMIT 50
    `

    return NextResponse.json({ ok: true, payments: rows })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return NextResponse.json({ ok: false, error: msg.slice(0, 200) }, { status: 500 })
  }
}
