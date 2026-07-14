import assert from 'node:assert/strict'
import test from 'node:test'
import { AROON_SHADOW_CONFIG, calculateAroonPercent, evaluateAroonShadow, type AroonShadowCandle, type AroonShadowConfig } from '../../lib/aroon-shadow'

const hour = 60 * 60 * 1000

function config(overrides: Partial<AroonShadowConfig> = {}): AroonShadowConfig {
  return {
    ...AROON_SHADOW_CONFIG,
    signalPeriod: 4,
    statePeriod: 2,
    emaFastPeriod: 2,
    emaSlowPeriod: 3,
    kijunPeriod: 2,
    atrPeriod: 2,
    supertrendEmaPeriod: 2,
    minimumClosedCandles: 6,
    ...overrides,
  }
}

function candlesFrom(highs: number[], lows: number[], startMs = Date.UTC(2026, 6, 6, 0)): AroonShadowCandle[] {
  return highs.map((high, index) => {
    const low = lows[index]
    const open = (high + low) / 2
    const openTime = startMs + index * hour
    return { openTime, closeTime: openTime + hour - 1, open, high, low, close: open }
  })
}

function stableCandles(count: number): AroonShadowCandle[] {
  return Array.from({ length: count }, (_, index) => {
    const openTime = Date.UTC(2026, 6, 6, 0) + index * hour
    const close = 100 + Math.sin(index / 8) * 3 + index * 0.02
    return {
      openTime,
      closeTime: openTime + hour - 1,
      open: close - 0.2,
      high: close + 1,
      low: close - 1,
      close,
    }
  })
}

test('uses latest and first tie breaks exactly', () => {
  const values = [9, 10, 10, 8, 7]
  assert.equal(calculateAroonPercent(values, 4, 4, 'high', 'latest'), 50)
  assert.equal(calculateAroonPercent(values, 4, 4, 'high', 'first'), 25)
})

test('detects strict long and short base crosses', () => {
  const long = evaluateAroonShadow({
    candles: candlesFrom([10, 7, 7, 7, 7, 11], [5, 5, 5, 5, 0, 1]),
    asOfMs: Date.UTC(2026, 6, 6, 6),
    config: config(),
  })
  const short = evaluateAroonShadow({
    candles: candlesFrom([7, 7, 7, 7, 10, 7], [0, 5, 5, 5, 5, -1]),
    asOfMs: Date.UTC(2026, 6, 6, 6),
    config: config(),
  })
  assert.equal(long.baseSignal, 'LONG')
  assert.equal(short.baseSignal, 'SHORT')
})

test('requires 600 closed candles for the champion configuration', () => {
  const candles = stableCandles(599)
  const result = evaluateAroonShadow({ candles, asOfMs: candles[candles.length - 1].closeTime })
  assert.equal(result.status, 'not_ready')
  assert.equal(result.reason, 'not_enough_closed_candles')
})

test('ignores an unfinished candle', () => {
  const candles = stableCandles(600)
  const asOfMs = candles[candles.length - 1].closeTime
  const baseline = evaluateAroonShadow({ candles, asOfMs })
  const nextOpen = candles[candles.length - 1].openTime + hour
  const unfinished = {
    openTime: nextOpen,
    closeTime: nextOpen + hour - 1,
    open: 100,
    high: 1_000_000,
    low: 0.000001,
    close: 100,
  }
  const withUnfinished = evaluateAroonShadow({ candles: [...candles, unfinished], asOfMs })
  assert.equal(withUnfinished.ignoredCandleCount, 1)
  assert.equal(withUnfinished.inputHash, baseline.inputHash)
  assert.equal(withUnfinished.direction, baseline.direction)
  assert.equal(withUnfinished.baseSignal, baseline.baseSignal)
  assert.equal(withUnfinished.trend4, baseline.trend4)
})

test('rejects a candle that does not span exactly one hour', () => {
  const candles = stableCandles(600)
  candles[candles.length - 1] = { ...candles[candles.length - 1], closeTime: candles[candles.length - 1].closeTime - 1 }
  const result = evaluateAroonShadow({ candles, asOfMs: candles[candles.length - 1].closeTime })
  assert.equal(result.status, 'invalid_input')
})

test('requires explicit compatibility mode for a discontinuous history', () => {
  const candles = stableCandles(600)
  for (let index = 300; index < candles.length; index += 1) {
    candles[index] = { ...candles[index], openTime: candles[index].openTime + hour, closeTime: candles[index].closeTime + hour }
  }
  const asOfMs = candles[candles.length - 1].closeTime
  assert.equal(evaluateAroonShadow({ candles, asOfMs }).status, 'invalid_input')
  assert.equal(evaluateAroonShadow({ candles, asOfMs, allowDiscontinuousHistory: true }).status, 'ready')
})

test('keeps the custom configuration in its result fingerprint', () => {
  const candles = stableCandles(7)
  const customConfig = config({ algorithmVersion: 'test-config-v1' })
  const ready = evaluateAroonShadow({ candles, asOfMs: candles[candles.length - 1].closeTime, config: customConfig })
  const stricterWarmup = evaluateAroonShadow({ candles, asOfMs: candles[candles.length - 1].closeTime, config: { ...customConfig, minimumClosedCandles: 7 } })
  assert.equal(ready.algorithmVersion, 'test-config-v1')
  assert.equal(stricterWarmup.algorithmVersion, 'test-config-v1')
  assert.notEqual(ready.inputHash, stricterWarmup.inputHash)
})

test('is deterministic and has no dependency on runtime time', () => {
  const candles = stableCandles(600)
  const input = { candles, asOfMs: candles[candles.length - 1].closeTime }
  const first = evaluateAroonShadow(input)
  for (let index = 0; index < 100; index += 1) {
    assert.deepEqual(evaluateAroonShadow(input), first)
  }
})
