import assert from 'node:assert/strict'
import test from 'node:test'
import {
  AROON_ADMIN_STRATEGY_ID,
  AROON_ADMIN_STRATEGY_LABEL,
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

test('parses Binance Futures klines into strict Aroon candles', () => {
  const candles = parseAroonFuturesKlines([[1, '10', '12', '9', '11', '100', 3]])
  assert.deepEqual(candles, [{ openTime: 1, open: 10, high: 12, low: 9, close: 11, closeTime: 3 }])
  assert.throws(() => parseAroonFuturesKlines([[1, '10']]))
})

test('formats the new method as observation-only, not an AUTO trade', () => {
  const result = signalResult()
  const message = formatAroonTelegramMessage('BTCUSDT', result)
  assert.ok(message.includes(AROON_ADMIN_STRATEGY_LABEL))
  assert.match(message, /LONG BTC\/USDT/)
  assert.match(message, /автосделка не создаётся/)
  assert.doesNotMatch(message, /AUTO/)
  assert.match(formatAroonNotification('BTCUSDT', result), /без автосделки/)
})

test('stores a distinct source payload for the Aroon method', () => {
  const payload = createAroonSignalPayload(signalResult())
  const source = payload.source as Record<string, unknown>
  assert.equal(source.id, AROON_ADMIN_STRATEGY_ID)
  assert.equal(source.label, AROON_ADMIN_STRATEGY_LABEL)
  assert.equal(source.mode, 'observation_only')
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
