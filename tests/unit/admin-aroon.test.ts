import assert from 'node:assert/strict'
import test from 'node:test'
import {
  AROON_ADMIN_STRATEGY_ID,
  AROON_ADMIN_STRATEGY_LABEL,
  AROON_AUTO_TRADE_CONFIG,
  calculateAroonTradeExit,
  createAroonTradePlan,
  createAroonSignalPayload,
  formatAroonNotification,
  formatAroonTelegramMessage,
  isActionableAroonResult,
  parseAroonFuturesKlines,
} from '../../lib/aroon-admin'
import { hasBearerSecret, isExactAdminEmail } from '../../lib/admin-identity'
import type { AroonShadowResult } from '../../lib/aroon-shadow'

function signalResult(direction: 'LONG' | 'SHORT' | 'WAIT' = 'LONG'): AroonShadowResult {
  return {
    algorithmVersion: 'aroon479-trend4-kf1-v1',
    status: 'ready',
    direction,
    baseSignal: direction,
    closedCandleCount: 649,
    ignoredCandleCount: 1,
    inputHash: 'abc12345',
    asOfMs: Date.UTC(2026, 6, 15, 10),
    asOfCandleOpenMs: Date.UTC(2026, 6, 15, 9),
    asOfCandleCloseMs: Date.UTC(2026, 6, 15, 9, 59, 59, 999),
    entryOpenMs: Date.UTC(2026, 6, 15, 10),
    entryWeekdayEligible: true,
    aroonUp: 98.5,
    aroonDown: 3.5,
    trend4: 4,
    emaState: 1,
    ichimokuState: 1,
    aroonState: 1,
    supertrendState: 1,
    reason: 'signal_ready',
  }
}

function assertClose(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} is not close to ${expected}`)
}

test('parses Binance Futures klines into strict Aroon candles', () => {
  const candles = parseAroonFuturesKlines([[1, '10', '12', '9', '11', '100', 3]])
  assert.deepEqual(candles, [{ openTime: 1, open: 10, high: 12, low: 9, close: 11, closeTime: 3 }])
  assert.throws(() => parseAroonFuturesKlines([[1, '10']]))
})

test('formats the new method as a labelled AI auto trade', () => {
  const result = signalResult()
  const plan = createAroonTradePlan(result, 100, result.entryOpenMs!)
  assert.ok(plan)
  const message = formatAroonTelegramMessage('BTCUSDT', result, plan, 'created')
  assert.ok(message.includes(AROON_ADMIN_STRATEGY_LABEL))
  assert.match(message, /AUTO LONG BTC\/USDT/)
  assert.match(message, /AI-автосделка открыта/)
  assert.match(message, /SL 5\.0%/)
  assert.doesNotMatch(message, /Режим наблюдения/)
  assert.match(formatAroonNotification('BTCUSDT', result, 'created'), /AI-автосделка открыта/)
})

test('stores a distinct auto-trade source payload for the Aroon method', () => {
  const result = signalResult()
  const plan = createAroonTradePlan(result, 100, result.entryOpenMs!)
  assert.ok(plan)
  const payload = createAroonSignalPayload(result, plan)
  const source = payload.source as Record<string, unknown>
  assert.equal(source.id, AROON_ADMIN_STRATEGY_ID)
  assert.equal(source.label, AROON_ADMIN_STRATEGY_LABEL)
  assert.equal(source.mode, 'auto_trade')
  assert.equal((payload.trade as Record<string, unknown>).amount, AROON_AUTO_TRADE_CONFIG.amount)
})

test('uses the validated next-open, TP/SL, slippage and commission model', () => {
  const longResult = signalResult('LONG')
  const longPlan = createAroonTradePlan(longResult, 100, longResult.entryOpenMs!)
  assert.ok(longPlan)
  assertClose(longPlan.entryPrice, 100.03)
  assertClose(longPlan.takeProfitPrice, 105.0315)
  assertClose(longPlan.stopLossPrice, 95.0285)
  const longExit = calculateAroonTradeExit(longPlan, longPlan.takeProfitPrice)
  assert.ok(longExit.executedExitPrice < longPlan.takeProfitPrice)
  assert.ok(longExit.pnlPct > 4.8 && longExit.pnlPct < 5)

  const shortResult = signalResult('SHORT')
  const shortPlan = createAroonTradePlan(shortResult, 100, shortResult.entryOpenMs!)
  assert.ok(shortPlan)
  assertClose(shortPlan.entryPrice, 99.97)
  assertClose(shortPlan.takeProfitPrice, 94.9715)
  assertClose(shortPlan.stopLossPrice, 104.9685)
  const shortExit = calculateAroonTradeExit(shortPlan, shortPlan.stopLossPrice)
  assert.ok(shortExit.executedExitPrice > shortPlan.stopLossPrice)
  assert.ok(shortExit.pnlPct < -5)
  assert.equal(
    createAroonTradePlan(longResult, 100, longResult.entryOpenMs! + AROON_AUTO_TRADE_CONFIG.entryWindowMs + 1),
    null,
  )
})

test('accepts only ready actionable Aroon directions', () => {
  assert.equal(isActionableAroonResult(signalResult('LONG')), true)
  assert.equal(isActionableAroonResult(signalResult('SHORT')), true)
  assert.equal(isActionableAroonResult(signalResult('WAIT')), false)
})

test('accepts only the exact verified admin identity and bearer secret', () => {
  assert.equal(isExactAdminEmail(' Kotvukai@gmail.com '), true)
  assert.equal(isExactAdminEmail('kotvukasi@gmail.com'), false)
  assert.equal(isExactAdminEmail('someone@example.com'), false)
  assert.equal(hasBearerSecret('Bearer cron-secret', 'cron-secret'), true)
  assert.equal(hasBearerSecret('Bearer wrong-secret', 'cron-secret'), false)
  assert.equal(hasBearerSecret(null, 'cron-secret'), false)
})
