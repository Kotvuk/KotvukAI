import { type AroonShadowCandle, type AroonShadowResult } from '@/lib/aroon-shadow'

export const AROON_ADMIN_STRATEGY_ID = 'aroon479-trend4'
export const AROON_ADMIN_STRATEGY_LABEL = 'Aroon(479) + Trend4'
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

export function formatAroonTelegramMessage(symbol: string, result: AroonShadowResult): string {
  const icon = result.direction === 'LONG' ? '📈' : '📉'
  const entry = result.entryOpenMs === null ? '—' : formatUtc(result.entryOpenMs)
  return [
    `🧪 <b>НОВЫЙ МЕТОД · ${AROON_ADMIN_STRATEGY_LABEL}</b>`,
    `${icon} <b>${result.direction} ${toAroonDisplaySymbol(symbol)}</b> · 1h`,
    `Вход: следующая свеча · ${entry}`,
    `Trend4: <b>${signed(result.trend4)}</b> | Aroon: ${precision(result.aroonUp)} / ${precision(result.aroonDown)}`,
    `Версия: ${result.algorithmVersion}`,
    '<i>Режим наблюдения: автосделка не создаётся</i>',
  ].join('\n')
}

export function formatAroonNotification(symbol: string, result: AroonShadowResult): string {
  return `🧪 ${AROON_ADMIN_STRATEGY_LABEL} · ${result.direction} ${toAroonDisplaySymbol(symbol)} · Trend4 ${signed(result.trend4)} · без автосделки`
}

export function createAroonSignalPayload(result: AroonShadowResult): Record<string, unknown> {
  return {
    source: {
      id: AROON_ADMIN_STRATEGY_ID,
      label: AROON_ADMIN_STRATEGY_LABEL,
      mode: 'observation_only',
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
  }
}
