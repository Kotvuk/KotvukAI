export type AroonShadowDirection = 'LONG' | 'SHORT' | 'WAIT'
export type AroonShadowStatus = 'ready' | 'not_ready' | 'invalid_input'
export type AroonExtremeKind = 'high' | 'low'
export type AroonTieBreak = 'first' | 'latest'

export interface AroonShadowCandle {
  openTime: number
  closeTime: number
  open: number
  high: number
  low: number
  close: number
}

export interface AroonShadowConfig {
  algorithmVersion: string
  signalPeriod: number
  statePeriod: number
  emaFastPeriod: number
  emaSlowPeriod: number
  kijunPeriod: number
  atrPeriod: number
  supertrendEmaPeriod: number
  supertrendMultiplier: number
  threshold: number
  minimumClosedCandles: number
  timeframeMs: number
}

export interface AroonShadowResult {
  algorithmVersion: string
  status: AroonShadowStatus
  direction: AroonShadowDirection
  baseSignal: AroonShadowDirection
  closedCandleCount: number
  ignoredCandleCount: number
  inputHash: string | null
  asOfMs: number
  asOfCandleOpenMs: number | null
  asOfCandleCloseMs: number | null
  entryOpenMs: number | null
  entryWeekdayEligible: boolean | null
  aroonUp: number | null
  aroonDown: number | null
  trend4: number | null
  emaState: number | null
  ichimokuState: number | null
  aroonState: number | null
  supertrendState: number | null
  reason: string | null
}

export const AROON_SHADOW_CONFIG: AroonShadowConfig = {
  algorithmVersion: 'aroon479-trend4-kf1-v1',
  signalPeriod: 479,
  statePeriod: 25,
  emaFastPeriod: 20,
  emaSlowPeriod: 50,
  kijunPeriod: 26,
  atrPeriod: 10,
  supertrendEmaPeriod: 20,
  supertrendMultiplier: 1,
  threshold: 1,
  minimumClosedCandles: 600,
  timeframeMs: 60 * 60 * 1000,
}

function isFiniteNumber(value: number): boolean {
  return Number.isFinite(value)
}

function validateConfig(config: AroonShadowConfig): boolean {
  return typeof config.algorithmVersion === 'string'
    && config.algorithmVersion.length > 0
    && [
    config.signalPeriod,
    config.statePeriod,
    config.emaFastPeriod,
    config.emaSlowPeriod,
    config.kijunPeriod,
    config.atrPeriod,
    config.supertrendEmaPeriod,
    config.minimumClosedCandles,
    config.timeframeMs,
  ].every(value => Number.isInteger(value) && value > 0)
    && isFiniteNumber(config.supertrendMultiplier)
    && isFiniteNumber(config.threshold)
    && config.minimumClosedCandles >= config.signalPeriod + 2
}

function validateCandles(candles: AroonShadowCandle[], timeframeMs: number, allowDiscontinuousHistory: boolean): boolean {
  for (let index = 0; index < candles.length; index += 1) {
    const candle = candles[index]
    if (![candle.openTime, candle.closeTime, candle.open, candle.high, candle.low, candle.close].every(isFiniteNumber)) return false
    if (candle.closeTime !== candle.openTime + timeframeMs - 1 || candle.high < candle.low || candle.high < candle.open || candle.high < candle.close || candle.low > candle.open || candle.low > candle.close) return false
    if (!allowDiscontinuousHistory && index > 0 && candle.openTime - candles[index - 1].openTime !== timeframeMs) return false
  }
  return true
}

function fnv1a(value: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function inputHash(candles: AroonShadowCandle[], config: AroonShadowConfig): string {
  const configPart = [
    config.algorithmVersion,
    config.signalPeriod,
    config.statePeriod,
    config.emaFastPeriod,
    config.emaSlowPeriod,
    config.kijunPeriod,
    config.atrPeriod,
    config.supertrendEmaPeriod,
    config.supertrendMultiplier,
    config.threshold,
    config.minimumClosedCandles,
    config.timeframeMs,
  ].join('|')
  const candlePart = candles.map(candle => [candle.openTime, candle.closeTime, candle.open, candle.high, candle.low, candle.close].join(',')).join(';')
  return fnv1a(`${configPart}|${candlePart}`)
}

function ema(values: number[], period: number): number[] {
  const alpha = 2 / (period + 1)
  const output: number[] = []
  for (let index = 0; index < values.length; index += 1) {
    output.push(index === 0 ? values[index] : alpha * values[index] + (1 - alpha) * output[index - 1])
  }
  return output
}

function rma(values: number[], period: number): number[] {
  const alpha = 1 / period
  const output: number[] = []
  for (let index = 0; index < values.length; index += 1) {
    output.push(index === 0 ? values[index] : alpha * values[index] + (1 - alpha) * output[index - 1])
  }
  return output
}

function rollingExtreme(values: number[], start: number, end: number, kind: AroonExtremeKind): number {
  let result = values[start]
  for (let index = start + 1; index <= end; index += 1) {
    if (kind === 'high' ? values[index] > result : values[index] < result) result = values[index]
  }
  return result
}

export function calculateAroonPercent(
  values: number[],
  index: number,
  period: number,
  kind: AroonExtremeKind,
  tieBreak: AroonTieBreak,
): number | null {
  if (index < period || period <= 0) return null
  const start = index - period
  let extreme = values[start]
  let position = 0
  for (let offset = 1; offset <= period; offset += 1) {
    const value = values[start + offset]
    const better = kind === 'high' ? value > extreme : value < extreme
    const equal = value === extreme
    if (better || (equal && tieBreak === 'latest')) {
      extreme = value
      position = offset
    }
  }
  return 100 * position / period
}

function aroonBaseSignal(highs: number[], lows: number[], index: number, period: number): { signal: AroonShadowDirection; up: number | null; down: number | null } {
  const previousUp = calculateAroonPercent(highs, index - 1, period, 'high', 'latest')
  const previousDown = calculateAroonPercent(lows, index - 1, period, 'low', 'latest')
  const up = calculateAroonPercent(highs, index, period, 'high', 'latest')
  const down = calculateAroonPercent(lows, index, period, 'low', 'latest')
  if ([previousUp, previousDown, up, down].some(value => value === null)) return { signal: 'WAIT', up, down }
  if (previousUp! < previousDown! && up! > down!) return { signal: 'LONG', up, down }
  if (previousUp! > previousDown! && up! < down!) return { signal: 'SHORT', up, down }
  return { signal: 'WAIT', up, down }
}

function trend4(candles: AroonShadowCandle[], config: AroonShadowConfig): { score: number; emaState: number; ichimokuState: number; aroonState: number; supertrendState: number } {
  const highs = candles.map(candle => candle.high)
  const lows = candles.map(candle => candle.low)
  const closes = candles.map(candle => candle.close)
  const lastIndex = candles.length - 1
  const emaFast = ema(closes, config.emaFastPeriod)
  const emaSlow = ema(closes, config.emaSlowPeriod)
  const emaState = emaFast[lastIndex] > emaSlow[lastIndex] ? 1 : -1
  const kijunHigh = rollingExtreme(highs, lastIndex - config.kijunPeriod + 1, lastIndex, 'high')
  const kijunLow = rollingExtreme(lows, lastIndex - config.kijunPeriod + 1, lastIndex, 'low')
  const ichimokuState = closes[lastIndex] > (kijunHigh + kijunLow) / 2 ? 1 : -1
  const aroonUp = calculateAroonPercent(highs, lastIndex, config.statePeriod, 'high', 'first')
  const aroonDown = calculateAroonPercent(lows, lastIndex, config.statePeriod, 'low', 'first')
  const aroonState = aroonUp! > aroonDown! ? 1 : -1
  const trueRanges = candles.map((candle, index) => {
    if (index === 0) return candle.high - candle.low
    const previousClose = candles[index - 1].close
    return Math.max(candle.high - candle.low, Math.abs(candle.high - previousClose), Math.abs(candle.low - previousClose))
  })
  const atr = rma(trueRanges, config.atrPeriod)
  const emaMid = ema(closes, config.supertrendEmaPeriod)
  const upper = emaMid[lastIndex] + config.supertrendMultiplier * atr[lastIndex]
  const lower = emaMid[lastIndex] - config.supertrendMultiplier * atr[lastIndex]
  const supertrendState = closes[lastIndex] > upper ? 1 : closes[lastIndex] < lower ? -1 : 0
  return {
    score: emaState + ichimokuState + aroonState + supertrendState,
    emaState,
    ichimokuState,
    aroonState,
    supertrendState,
  }
}

function blankResult(status: AroonShadowStatus, asOfMs: number, closedCandleCount: number, ignoredCandleCount: number, reason: string, algorithmVersion: string): AroonShadowResult {
  return {
    algorithmVersion,
    status,
    direction: 'WAIT',
    baseSignal: 'WAIT',
    closedCandleCount,
    ignoredCandleCount,
    inputHash: null,
    asOfMs,
    asOfCandleOpenMs: null,
    asOfCandleCloseMs: null,
    entryOpenMs: null,
    entryWeekdayEligible: null,
    aroonUp: null,
    aroonDown: null,
    trend4: null,
    emaState: null,
    ichimokuState: null,
    aroonState: null,
    supertrendState: null,
    reason,
  }
}

export function evaluateAroonShadow({
  candles,
  asOfMs,
  config = AROON_SHADOW_CONFIG,
  allowDiscontinuousHistory = false,
}: {
  candles: AroonShadowCandle[]
  asOfMs: number
  config?: AroonShadowConfig
  allowDiscontinuousHistory?: boolean
}): AroonShadowResult {
  const algorithmVersion = typeof config.algorithmVersion === 'string' ? config.algorithmVersion : AROON_SHADOW_CONFIG.algorithmVersion
  if (!isFiniteNumber(asOfMs) || !validateConfig(config) || !validateCandles(candles, config.timeframeMs, allowDiscontinuousHistory)) {
    return blankResult('invalid_input', asOfMs, 0, 0, 'invalid_input', algorithmVersion)
  }
  const closedCandles = candles.filter(candle => candle.closeTime <= asOfMs)
  const ignoredCandleCount = candles.length - closedCandles.length
  if (closedCandles.length < config.minimumClosedCandles) {
    return blankResult('not_ready', asOfMs, closedCandles.length, ignoredCandleCount, 'not_enough_closed_candles', algorithmVersion)
  }
  const lastIndex = closedCandles.length - 1
  const highs = closedCandles.map(candle => candle.high)
  const lows = closedCandles.map(candle => candle.low)
  const base = aroonBaseSignal(highs, lows, lastIndex, config.signalPeriod)
  const consensus = trend4(closedCandles, config)
  const lastCandle = closedCandles[lastIndex]
  const entryOpenMs = lastCandle.openTime + config.timeframeMs
  const entryDay = new Date(entryOpenMs).getUTCDay()
  const entryWeekdayEligible = entryDay !== 0 && entryDay !== 6
  const direction = base.signal === 'LONG' && consensus.score >= config.threshold && entryWeekdayEligible
    ? 'LONG'
    : base.signal === 'SHORT' && consensus.score <= -config.threshold && entryWeekdayEligible
      ? 'SHORT'
      : 'WAIT'
  const reason = direction !== 'WAIT'
    ? 'signal_ready'
    : !entryWeekdayEligible
      ? 'next_entry_is_weekend'
      : base.signal === 'WAIT'
        ? 'no_aroon_cross'
        : 'trend4_threshold_not_met'
  return {
    algorithmVersion: config.algorithmVersion,
    status: 'ready',
    direction,
    baseSignal: base.signal,
    closedCandleCount: closedCandles.length,
    ignoredCandleCount,
    inputHash: inputHash(closedCandles, config),
    asOfMs,
    asOfCandleOpenMs: lastCandle.openTime,
    asOfCandleCloseMs: lastCandle.closeTime,
    entryOpenMs,
    entryWeekdayEligible,
    aroonUp: base.up,
    aroonDown: base.down,
    trend4: consensus.score,
    emaState: consensus.emaState,
    ichimokuState: consensus.ichimokuState,
    aroonState: consensus.aroonState,
    supertrendState: consensus.supertrendState,
    reason,
  }
}
