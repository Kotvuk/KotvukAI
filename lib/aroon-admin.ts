import { type AroonShadowCandle, type AroonShadowResult } from '@/lib/aroon-shadow'

export const AROON_ADMIN_STRATEGY_ID = 'aroon479-trend4'
export const AROON_ADMIN_STRATEGY_LABEL = 'Aroon(479) + Trend4'
export const AROON_AUTO_TRADE_CONFIG = {
  amount: 500,
  leverage: 1,
  stopLossPct: 0.05,
  takeProfitPct: 0.05,
  entrySlippagePct: 0.0003,
  exitSlippagePct: 0.0003,
  commissionPerSidePct: 0.0004,
  maxConcurrentTrades: 2,
  entryWindowMs: 5 * 60 * 1000,
} as const

export type AroonTradeExecutionStatus = 'created' | 'duplicate' | 'capacity' | 'insufficient_balance' | 'entry_window_closed' | 'missing_entry_price' | 'unavailable'

export interface AroonTradePlan {
  strategyId: typeof AROON_ADMIN_STRATEGY_ID
  direction: 'LONG' | 'SHORT'
  entryOpenMs: number
  rawEntryPrice: number
  entryPrice: number
  takeProfitPrice: number
  stopLossPrice: number
  amount: number
  leverage: number
}
export const AROON_LIVE_SYMBOLS = [
  'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT',
  'ADAUSDT', 'AVAXUSDT', 'LINKUSDT', 'DOTUSDT', 'TRXUSDT',
  'LTCUSDT', 'UNIUSDT', 'ATOMUSDT', 'FILUSDT', 'NEARUSDT',
  'ETCUSDT', 'XLMUSDT', 'ALGOUSDT', 'AAVEUSDT', 'SANDUSDT',
] as const

export function parseAroonFuturesKlines(payload: unknown): AroonShadowCandle[] {
  if (!Array.isArray(payload)) throw new Error('Binance returned an invalid kline payload')
  return payload.map(row => {
    if (!Array.isArray(row) || row.length < 7) throw new Error('Binance returned an invalid kline row')
    const candle = {
      openTime: Number(row[0]),
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      closeTime: Number(row[6]),
    }
    if (![candle.openTime, candle.open, candle.high, candle.low, candle.close, candle.closeTime].every(Number.isFinite)) {
      throw new Error('Binance returned a non-numeric kline')
    }
    return candle
  })
}

export function isActionableAroonResult(result: AroonShadowResult): result is AroonShadowResult & { direction: 'LONG' | 'SHORT'; entryOpenMs: number; asOfCandleCloseMs: number } {
  return result.status === 'ready'
    && (result.direction === 'LONG' || result.direction === 'SHORT')
    && result.entryOpenMs !== null
    && Number.isFinite(result.entryOpenMs)
    && result.asOfCandleCloseMs !== null
    && Number.isFinite(result.asOfCandleCloseMs)
}

export function createAroonTradePlan(result: AroonShadowResult, rawEntryPrice: number | null, nowMs = Date.now()): AroonTradePlan | null {
  if (!isActionableAroonResult(result) || rawEntryPrice === null || !Number.isFinite(rawEntryPrice) || rawEntryPrice <= 0) return null
  const age = nowMs - result.entryOpenMs
  if (age < 0 || age > AROON_AUTO_TRADE_CONFIG.entryWindowMs) return null
  const entryPrice = result.direction === 'LONG'
    ? rawEntryPrice * (1 + AROON_AUTO_TRADE_CONFIG.entrySlippagePct)
    : rawEntryPrice * (1 - AROON_AUTO_TRADE_CONFIG.entrySlippagePct)
  const takeProfitPrice = result.direction === 'LONG'
    ? entryPrice * (1 + AROON_AUTO_TRADE_CONFIG.takeProfitPct)
    : entryPrice * (1 - AROON_AUTO_TRADE_CONFIG.takeProfitPct)
  const stopLossPrice = result.direction === 'LONG'
    ? entryPrice * (1 - AROON_AUTO_TRADE_CONFIG.stopLossPct)
    : entryPrice * (1 + AROON_AUTO_TRADE_CONFIG.stopLossPct)
  return {
    strategyId: AROON_ADMIN_STRATEGY_ID,
    direction: result.direction,
    entryOpenMs: result.entryOpenMs,
    rawEntryPrice,
    entryPrice,
    takeProfitPrice,
    stopLossPrice,
    amount: AROON_AUTO_TRADE_CONFIG.amount,
    leverage: AROON_AUTO_TRADE_CONFIG.leverage,
  }
}

export function calculateAroonTradeExit(plan: Pick<AroonTradePlan, 'direction' | 'entryPrice' | 'amount' | 'leverage'>, rawExitPrice: number): { executedExitPrice: number; pnlPct: number; pnlUsd: number } {
  if (!Number.isFinite(rawExitPrice) || rawExitPrice <= 0) throw new Error('Aroon exit price is invalid')
  const executedExitPrice = plan.direction === 'LONG'
    ? rawExitPrice * (1 - AROON_AUTO_TRADE_CONFIG.exitSlippagePct)
    : rawExitPrice * (1 + AROON_AUTO_TRADE_CONFIG.exitSlippagePct)
  const rawReturn = plan.direction === 'LONG'
    ? (executedExitPrice - plan.entryPrice) / plan.entryPrice
    : (plan.entryPrice - executedExitPrice) / plan.entryPrice
  const pnlPct = (rawReturn - 2 * AROON_AUTO_TRADE_CONFIG.commissionPerSidePct) * plan.leverage * 100
  const pnlUsd = plan.amount * pnlPct / 100
  return { executedExitPrice, pnlPct, pnlUsd }
}

export function isAroonAutoTrade(trade: { strategy_id?: string | null }): boolean {
  return trade.strategy_id === AROON_ADMIN_STRATEGY_ID
}

export function toAroonDisplaySymbol(symbol: string): string {
  return symbol.endsWith('USDT') ? `${symbol.slice(0, -4)}/USDT` : symbol
}

function formatUtc(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').replace('.000Z', ' UTC')
}

function signed(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return `${value > 0 ? '+' : ''}${value}`
}

function precision(value: number | null): string {
  return value === null || !Number.isFinite(value) ? '—' : value.toFixed(1)
}

function price(value: number): string {
  return value >= 100 ? value.toFixed(2) : value.toFixed(4)
}

function executionText(status: AroonTradeExecutionStatus, plan: AroonTradePlan | null): string {
  if (status === 'created') return `<i>AI-автосделка открыта: $${plan?.amount ?? AROON_AUTO_TRADE_CONFIG.amount} · ${plan?.leverage ?? AROON_AUTO_TRADE_CONFIG.leverage}x</i>`
  if (status === 'duplicate') return '<i>AI-автосделка уже была открыта для этого сигнала</i>'
  if (status === 'capacity') return `<i>Сигнал есть, но AI-автосделка не открыта: лимит ${AROON_AUTO_TRADE_CONFIG.maxConcurrentTrades} Aroon-позиций</i>`
  if (status === 'insufficient_balance') return `<i>Сигнал есть, но AI-автосделка не открыта: требуется $${AROON_AUTO_TRADE_CONFIG.amount} AI-баланса</i>`
  if (status === 'entry_window_closed') return '<i>Сигнал есть, но AI-автосделка не открыта: окно входа следующей 1h-свечи прошло</i>'
  if (status === 'missing_entry_price') return '<i>Сигнал есть, но AI-автосделка не открыта: не получена цена открытия следующей свечи</i>'
  return '<i>Сигнал есть, но AI-автосделка временно не создана</i>'
}

export function formatAroonTelegramMessage(symbol: string, result: AroonShadowResult, plan: AroonTradePlan | null, status: AroonTradeExecutionStatus): string {
  const icon = result.direction === 'LONG' ? '📈' : '📉'
  const entry = result.entryOpenMs === null ? '—' : formatUtc(result.entryOpenMs)
  const tradeLines = plan
    ? [
        `Вход: $${price(plan.entryPrice)} · следующая свеча ${entry}`,
        `TP: $${price(plan.takeProfitPrice)} | SL: $${price(plan.stopLossPrice)}`,
        `Риск-модель: SL 5.0% · TP 5.0% · ${plan.leverage}x · $${plan.amount}`,
      ]
    : [`Вход: следующая свеча · ${entry}`]
  return [
    `🧪 <b>НОВЫЙ МЕТОД · ${AROON_ADMIN_STRATEGY_LABEL}</b>`,
    `${icon} <b>AUTO ${result.direction} ${toAroonDisplaySymbol(symbol)}</b> · 1h`,
    ...tradeLines,
    `Trend4: <b>${signed(result.trend4)}</b> | Aroon: ${precision(result.aroonUp)} / ${precision(result.aroonDown)}`,
    `Версия: ${result.algorithmVersion}`,
    executionText(status, plan),
  ].join('\n')
}

export function formatAroonNotification(symbol: string, result: AroonShadowResult, status: AroonTradeExecutionStatus): string {
  const state = status === 'created' ? 'AI-автосделка открыта' : executionText(status, null).replace(/<[^>]+>/g, '')
  return `🧪 ${AROON_ADMIN_STRATEGY_LABEL} · AUTO ${result.direction} ${toAroonDisplaySymbol(symbol)} · Trend4 ${signed(result.trend4)} · ${state}`
}

export function formatAroonTradeExitMessage(input: {
  symbol: string
  direction: 'long' | 'short'
  entryPrice: number
  triggerPrice: number
  executedExitPrice: number
  hit: 'tp' | 'sl'
  pnlPct: number
  pnlUsd: number
  leverage: number
}): string {
  const emoji = input.hit === 'tp' ? '✅' : '❌'
  const pnl = input.pnlPct >= 0 ? `+${input.pnlPct.toFixed(2)}%` : `${input.pnlPct.toFixed(2)}%`
  const usd = input.pnlUsd >= 0 ? `+$${input.pnlUsd.toFixed(2)}` : `-$${Math.abs(input.pnlUsd).toFixed(2)}`
  return `${emoji} <b>НОВЫЙ МЕТОД · ${AROON_ADMIN_STRATEGY_LABEL}</b>\n`
    + `<b>AUTO ${input.direction.toUpperCase()} ${toAroonDisplaySymbol(input.symbol)}</b> · ${input.leverage}x\n`
    + `Entry: $${price(input.entryPrice)} → ${input.hit.toUpperCase()}: $${price(input.triggerPrice)}\n`
    + `Исполнение: $${price(input.executedExitPrice)} · NET: <b>${pnl}</b> (${usd})`
}

export function formatAroonTradeExitNotification(symbol: string, direction: 'long' | 'short', hit: 'tp' | 'sl', pnlPct: number): string {
  const pnl = pnlPct >= 0 ? `+${pnlPct.toFixed(2)}%` : `${pnlPct.toFixed(2)}%`
  return `${hit === 'tp' ? '✅' : '❌'} ${AROON_ADMIN_STRATEGY_LABEL} · AUTO ${direction.toUpperCase()} ${toAroonDisplaySymbol(symbol)} — ${hit.toUpperCase()} (${pnl})`
}

export function createAroonSignalPayload(result: AroonShadowResult, plan: AroonTradePlan | null): Record<string, unknown> {
  return {
    source: {
      id: AROON_ADMIN_STRATEGY_ID,
      label: AROON_ADMIN_STRATEGY_LABEL,
      mode: 'auto_trade',
      algorithmVersion: result.algorithmVersion,
    },
    aroon: {
      baseSignal: result.baseSignal,
      trend4: result.trend4,
      aroonUp: result.aroonUp,
      aroonDown: result.aroonDown,
      entryOpenMs: result.entryOpenMs,
      asOfCandleOpenMs: result.asOfCandleOpenMs,
      asOfCandleCloseMs: result.asOfCandleCloseMs,
      inputHash: result.inputHash,
    },
    trade: plan && {
      amount: plan.amount,
      leverage: plan.leverage,
      rawEntryPrice: plan.rawEntryPrice,
      entryPrice: plan.entryPrice,
      takeProfitPrice: plan.takeProfitPrice,
      stopLossPrice: plan.stopLossPrice,
      entryOpenMs: plan.entryOpenMs,
      stopLossPct: AROON_AUTO_TRADE_CONFIG.stopLossPct,
      takeProfitPct: AROON_AUTO_TRADE_CONFIG.takeProfitPct,
      entrySlippagePct: AROON_AUTO_TRADE_CONFIG.entrySlippagePct,
      exitSlippagePct: AROON_AUTO_TRADE_CONFIG.exitSlippagePct,
      commissionPerSidePct: AROON_AUTO_TRADE_CONFIG.commissionPerSidePct,
    },
  }
}
