export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextRequest, NextResponse } from 'next/server'
import { getExactAdminUser, hasBearerSecret } from '@/lib/admin-access'
import {
  AROON_ADMIN_STRATEGY_ID,
  AROON_LIVE_SYMBOLS,
  createAroonSignalPayload,
  formatAroonNotification,
  formatAroonTelegramMessage,
  isActionableAroonResult,
  parseAroonFuturesKlines,
} from '@/lib/aroon-admin'
import { AROON_SHADOW_CONFIG, evaluateAroonShadow, type AroonShadowResult } from '@/lib/aroon-shadow'
import {
  claimAdminStrategySignalTelegram,
  createNotification,
  getUndeliveredAdminStrategySignals,
  markAdminStrategySignalTelegramSent,
  releaseAdminStrategySignalTelegram,
  saveAdminStrategySignal,
  initDB,
} from '@/lib/db'
import { sendTelegramToUser } from '@/lib/telegram'

async function evaluateSymbol(symbol: string, asOfMs: number): Promise<AroonShadowResult> {
  const response = await fetch(
    `https://fapi.binance.com/fapi/v1/klines?symbol=${symbol}&interval=1h&limit=650`,
    { cache: 'no-store', signal: AbortSignal.timeout(12_000) },
  )
  if (!response.ok) throw new Error(`Binance kline request failed for ${symbol}: ${response.status}`)
  const candles = parseAroonFuturesKlines(await response.json())
  return evaluateAroonShadow({ candles, asOfMs, config: AROON_SHADOW_CONFIG })
}

function getStoredTelegramMessage(payload: Record<string, unknown>): string | null {
  return typeof payload.telegramMessage === 'string' ? payload.telegramMessage : null
}

export async function POST(req: NextRequest) {
  if (!hasBearerSecret(req.headers.get('authorization'), process.env.AUTO_ANALYZE_SECRET)) {
    return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 })
  }

  try {
    await initDB()
  } catch {
    return NextResponse.json({ ok: false, error: 'Database initialization failed' }, { status: 503 })
  }

  let admin
  try {
    admin = await getExactAdminUser()
  } catch {
    return NextResponse.json({ ok: false, error: 'Exact admin could not be resolved' }, { status: 503 })
  }
  if (!admin) return NextResponse.json({ ok: false, error: 'Exact admin user not found' }, { status: 404 })
  if (!admin.telegram_chat_id) return NextResponse.json({ ok: false, error: 'Exact admin Telegram chat is not configured' }, { status: 409 })
  if (admin.auto_analyze_paused) return NextResponse.json({ ok: true, paused: true })

  const asOfMs = Date.now()
  const settled = await Promise.allSettled(AROON_LIVE_SYMBOLS.map(async symbol => {
    const result = await evaluateSymbol(symbol, asOfMs)
    if (!isActionableAroonResult(result)) return false
    const payload = {
      ...createAroonSignalPayload(result),
      telegramMessage: formatAroonTelegramMessage(symbol, result),
    }
    const saved = await saveAdminStrategySignal({
      ownerFirebaseUid: admin.firebase_uid,
      strategyId: AROON_ADMIN_STRATEGY_ID,
      strategyVersion: result.algorithmVersion,
      symbol,
      timeframe: '1h',
      direction: result.direction,
      closedCandleAt: new Date(result.asOfCandleCloseMs).toISOString(),
      entryOpenAt: new Date(result.entryOpenMs).toISOString(),
      payload,
    })
    if (saved.created) await createNotification(admin.id, formatAroonNotification(symbol, result))
    return saved.created
  }))

  const undelivered = await getUndeliveredAdminStrategySignals(admin.firebase_uid, AROON_ADMIN_STRATEGY_ID)
  let delivered = 0
  for (const signal of undelivered) {
    const message = getStoredTelegramMessage(signal.payload)
    if (!message) continue
    const claimed = await claimAdminStrategySignalTelegram(signal.id, admin.firebase_uid)
    if (!claimed) continue
    const sent = await sendTelegramToUser(admin.telegram_chat_id, message)
    if (sent) {
      await markAdminStrategySignalTelegramSent(signal.id, admin.firebase_uid)
      delivered += 1
    } else {
      await releaseAdminStrategySignalTelegram(signal.id, admin.firebase_uid)
    }
  }

  const failures = settled.filter(item => item.status === 'rejected').length
  const created = settled.filter(item => item.status === 'fulfilled' && item.value).length
  return NextResponse.json({ ok: true, scanned: AROON_LIVE_SYMBOLS.length, created, delivered, failures })
}
