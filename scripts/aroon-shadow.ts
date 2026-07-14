import { AROON_SHADOW_CONFIG, evaluateAroonShadow, type AroonShadowCandle } from '../lib/aroon-shadow'

const symbols = process.argv.slice(2).map(symbol => symbol.trim().toUpperCase()).filter(Boolean)

function validateSymbol(symbol: string): boolean {
  return /^[A-Z0-9]{6,20}$/.test(symbol)
}

function parseKline(row: unknown): AroonShadowCandle {
  if (!Array.isArray(row) || row.length < 7) throw new Error('Unexpected Binance kline response')
  const [openTime, open, high, low, close, , closeTime] = row
  const candle = {
    openTime: Number(openTime),
    closeTime: Number(closeTime),
    open: Number(open),
    high: Number(high),
    low: Number(low),
    close: Number(close),
  }
  if (![candle.openTime, candle.closeTime, candle.open, candle.high, candle.low, candle.close].every(Number.isFinite)) {
    throw new Error('Binance returned a non-numeric kline')
  }
  return candle
}

async function loadCandles(symbol: string): Promise<AroonShadowCandle[]> {
  const response = await fetch(`https://fapi.binance.com/fapi/v1/klines?symbol=${symbol}&interval=1h&limit=650`, { cache: 'no-store', signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`Binance request failed for ${symbol}: ${response.status}`)
  const payload: unknown = await response.json()
  if (!Array.isArray(payload)) throw new Error(`Binance returned an invalid payload for ${symbol}`)
  return payload.map(parseKline)
}

async function main(): Promise<void> {
  const requestedSymbols = symbols.length ? symbols : ['BTCUSDT']
  if (requestedSymbols.some(symbol => !validateSymbol(symbol))) throw new Error('Symbols must use Binance Futures notation, for example BTCUSDT')
  const asOfMs = Date.now()
  const results = await Promise.all(requestedSymbols.map(async symbol => ({
    symbol,
    result: evaluateAroonShadow({ candles: await loadCandles(symbol), asOfMs, config: AROON_SHADOW_CONFIG }),
  })))
  process.stdout.write(`${JSON.stringify({ shadowOnly: true, scope: 'per_symbol_signal_only', researchParity: 'binance_futures_adaptation_not_spot_champion_validation', source: 'Binance Futures 1h klines', asOfMs, results }, null, 2)}\n`)
}

main().catch(error => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
})
