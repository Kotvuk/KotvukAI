export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextRequest, NextResponse } from 'next/server'
import { getExactAdminUser, hasBearerSecret } from '@/lib/admin-access'
import {
  AROON_ADMIN_STRATEGY_ID,
  AROON_AUTO_TRADE_CONFIG,
  AROON_LIVE_SYMBOLS,
  createAroonTradePlan,
  createAroonSignalPayload,
  formatAroonNotification,
  formatAroonTelegramMessage,
  isActionableAroonResult,
  parseAroonFuturesKlines,
  type AroonTradeExecutionStatus,
} from '@/lib/aroon-admin'
import { AROON_SHADOW_CONFIG, evaluateAroonShadow, type AroonShadowResult } from '@/lib/aroon-shadow'
import {
  claimAdminStrategySignalTelegram,
  createNotification,
  createAdminStrategyTradeIfEligible,
  getUndeliveredAdminStrategySignals,
  initDB,
  markAdminStrategySignalTelegramSent,
  releaseAdminStrategySignalTelegram,
  saveAdminStrategySignal,
  updateAdminStrategySignalPayload,
} from '@/lib/db'
import { sendTelegramToUser } from '@/lib/telegram'

interface EvaluatedAroonSymbol {
  symbol: string
  result: AroonShadowResult
  rawEntryPrice: number | null
}

async function evaluateSymbol(symbol: string, asOfMs: number): Promise<EvaluatedAroonSymbol> {
  const response = await fetch(
    `https://fapi.binance.com/fapi/v1/klines?symbol=${symbol}&interval=1h&limit=650`,
    { cache: 'no-store', signal: AbortSignal.timeout(12_000) },
  )
  if (!response.ok) throw new Error(`Binance kline request failed for ${symbol}: ${response.status}`)
  const candles = parseAroonFuturesKlines(await response.json())
  const result = evaluateAroonShadow({ candles, asOfMs, config: AROON_SHADOW_CONFIG })
  const entryCandle = isActionableAroonResult(result)
    ? candles.find(candle => candle.openTime === result.entryOpenMs)
    : undefined
  return { symbol, result, rawEntryPrice: entryCandle?.open ?? null }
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
  const settled = await Promise.allSettled(AROON_LIVE_SYMBOLS.map(symbol => evaluateSymbol(symbol, asOfMs)))
  let signalsCreated = 0
  let tradesCreated = 0
  let tradesSkipped = 0

  for (const item of settled) {
    if (item.status !== 'fulfilled' || !isActionableAroonResult(item.value.result)) continue
    const { symbol, result, rawEntryPrice } = item.value
    const plan = createAroonTradePlan(result, rawEntryPrice)
    const initialPayload = createAroonSignalPayload(result, plan)
    const saved = await saveAdminStrategySignal({
      ownerFirebaseUid: admin.firebase_uid,
      strategyId: AROON_ADMIN_STRATEGY_ID,
      strategyVersion: result.algorithmVersion,
      symbol,
      timeframe: '1h',
      direction: result.direction,
      closedCandleAt: new Date(result.asOfCandleCloseMs).toISOString(),
      entryOpenAt: new Date(result.entryOpenMs).toISOString(),
      payload: initialPayload,
    })
    let executionStatus: AroonTradeExecutionStatus = rawEntryPrice === null ? 'missing_entry_price' : 'entry_window_closed'
    let tradeId: number | null = null
    if (plan) {
      try {
        const execution = await createAdminStrategyTradeIfEligible({
          signalId: saved.signal.id,
          ownerFirebaseUid: admin.firebase_uid,
          userId: admin.id,
          strategyId: AROON_ADMIN_STRATEGY_ID,
          pair: symbol.endsWith('USDT') ? `${symbol.slice(0, -4)}/USDT` : symbol,
          direction: result.direction,
          amount: plan.amount,
          entryPrice: plan.entryPrice,
          takeProfitPrice: plan.takeProfitPrice,
          stopLossPrice: plan.stopLossPrice,
          leverage: plan.leverage,
          entryOpenAt: new Date(plan.entryOpenMs).toISOString(),
          maxConcurrentTrades: AROON_AUTO_TRADE_CONFIG.maxConcurrentTrades,
        })
        executionStatus = execution.status
        tradeId = execution.trade?.id ?? null
      } catch {
        executionStatus = 'unavailable'
      }
    }
    const payload = {
      ...initialPayload,
      execution: { status: executionStatus, tradeId },
      telegramMessage: formatAroonTelegramMessage(symbol, result, plan, executionStatus),
    }
    await updateAdminStrategySignalPayload(saved.signal.id, admin.firebase_uid, payload)
    if (saved.created || executionStatus === 'created') {
      await createNotification(admin.id, formatAroonNotification(symbol, result, executionStatus))
    }
    if (saved.created) signalsCreated += 1
    if (executionStatus === 'created') tradesCreated += 1
    if (executionStatus !== 'created' && executionStatus !== 'duplicate') tradesSkipped += 1
  }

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
  return NextResponse.json({
    ok: true,
    scanned: AROON_LIVE_SYMBOLS.length,
    signalsCreated,
    tradesCreated,
    tradesSkipped,
    delivered,
    failures,
  })
}
