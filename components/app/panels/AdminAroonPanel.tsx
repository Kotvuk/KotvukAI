'use client'

import { useEffect, useState } from 'react'
import { fmtAlmaty } from '@/lib/fmt'

interface AdminAroonSignal {
  id: number
  strategy_version: string
  symbol: string
  timeframe: string
  direction: 'LONG' | 'SHORT'
  entry_open_at: string
  created_at: string
  payload: Record<string, unknown>
}

function readAroonValue(signal: AdminAroonSignal, key: string): number | null {
  const aroon = signal.payload.aroon
  if (!aroon || typeof aroon !== 'object') return null
  const value = (aroon as Record<string, unknown>)[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function displaySymbol(symbol: string): string {
  return symbol.endsWith('USDT') ? `${symbol.slice(0, -4)}/USDT` : symbol
}

function signed(value: number | null): string {
  if (value === null) return '—'
  return `${value > 0 ? '+' : ''}${value}`
}

export default function AdminAroonPanel() {
  const [signals, setSignals] = useState<AdminAroonSignal[]>([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    fetch('/api/admin/aroon/signals')
      .then(response => response.json())
      .then(data => { if (data.ok) setSignals(data.signals || []) })
      .catch(() => {})
      .finally(() => setLoaded(true))
  }, [])

  return (
    <div className="tbox" style={{ marginTop: 12, border: '1px solid rgba(0, 212, 255, 0.35)' }}>
      <div className="thead">
        <span className="thead-t">🧪 Новый метод · Aroon(479) + Trend4</span>
        <span style={{ marginLeft: 'auto', fontSize: '.56rem', color: 'var(--cyan)' }}>только администратор · без автосделок</span>
      </div>
      <div className="twrap">
        <table className="tbl">
          <thead>
            <tr><th>Время</th><th>Пара</th><th>TF</th><th>Сигнал</th><th>Trend4</th><th>Следующий вход</th><th>Версия</th></tr>
          </thead>
          <tbody>
            {signals.map(signal => {
              const trend4 = readAroonValue(signal, 'trend4')
              return (
                <tr key={signal.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtAlmaty(signal.created_at)}</td>
                  <td>{displaySymbol(signal.symbol)}</td>
                  <td>{signal.timeframe}</td>
                  <td><span className={`tag tag-${signal.direction === 'LONG' ? 'long' : 'short'}`}>{signal.direction}</span></td>
                  <td>{signed(trend4)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtAlmaty(signal.entry_open_at)}</td>
                  <td style={{ fontSize: '.56rem', color: 'var(--muted)' }}>{signal.strategy_version}</td>
                </tr>
              )
            })}
            {loaded && signals.length === 0 && (
              <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--dim)', padding: 18, fontSize: '.63rem' }}>Новых Aroon-сигналов пока нет.</td></tr>
            )}
            {!loaded && (
              <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--dim)', padding: 18, fontSize: '.63rem' }}>Загрузка Aroon-сигналов…</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
