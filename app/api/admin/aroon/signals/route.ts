export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { requireExactAdmin } from '@/lib/admin-access'
import { AROON_ADMIN_STRATEGY_ID } from '@/lib/aroon-admin'
import { getAdminStrategySignals } from '@/lib/db'

export async function GET(req: NextRequest) {
  const admin = await requireExactAdmin(req)
  if (!admin) return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 })

  const signals = await getAdminStrategySignals(admin.firebase_uid, AROON_ADMIN_STRATEGY_ID, 20)
  return NextResponse.json({ ok: true, signals })
}
