'use client'

import React from 'react'
import {
  Sparkles,
  Compass,
} from 'lucide-react'

export interface TargetItem {
  price: number
  channelName?: string
  publishedAt?: string
  sentiment?: number
}

interface TargetCorridorProps {
  prices: number[]
  avgPrice: number | null
  ticker: string
  targets?: TargetItem[]
  totalRecommendations?: number
}

function formatPrice(p: number | null | undefined): string {
  if (p == null) return '—'
  if (p >= 100) return p.toFixed(0)
  if (p >= 1) return p.toFixed(2)
  return p.toFixed(4)
}

export default function TargetCorridor({
  prices,
  avgPrice,
  ticker,
  targets = [],
  totalRecommendations = 0,
}: TargetCorridorProps) {
  const minPrice = prices.length > 0 ? Math.min(...prices) : 0
  const maxPrice = prices.length > 0 ? Math.max(...prices) : 0
  const count = prices.length
  const isSingleTarget = count === 1 || (count > 1 && minPrice === maxPrice)
  const isZeroTarget = !prices || prices.length === 0 || avgPrice === null
  const primaryTarget = avgPrice ?? (prices.length > 0 ? prices[0] : 0)

  const range = maxPrice - minPrice || 1
  const avgPos = Math.max(0, Math.min(100, ((primaryTarget - minPrice) / range) * 100))
  const spread = maxPrice - minPrice
  const spreadPct = minPrice > 0 ? (spread / minPrice) * 100 : 0
  const singleChannelName = targets.length > 0 ? targets[0]?.channelName : undefined

  return (
    <div className="p-5 md:p-6 rounded-2xl bg-[#141B2D]/70 backdrop-blur-xl border border-white/5 shadow-xl shadow-black/20 relative overflow-hidden transition-all duration-300">
      {/* Ambient background glow */}
      <div className="absolute top-0 right-1/4 w-48 h-48 bg-[#00D4AA]/5 blur-3xl rounded-full pointer-events-none" />

      <div className="mb-5 relative z-10">
        <h3 className="text-base font-bold text-[#F1F5F9]">Price targets</h3>
        <p className="text-sm text-[#8B95A8] mt-1">
          {isZeroTarget
            ? `No price target yet${totalRecommendations > 0 ? ` across ${totalRecommendations} calls` : ''} for ${ticker}.`
            : isSingleTarget
            ? (singleChannelName ? `One target, from ${singleChannelName}.` : 'One target.')
            : `${count} targets for ${ticker}.`}
        </p>
      </div>

      {/* Visual Corridor / Horizon Area */}
      <div className="space-y-4 mb-6 relative z-10 px-2 sm:px-4">
        {isZeroTarget ? (
          /* Zero Target Horizon */
          <div className="relative h-14 rounded-xl bg-[#0A0F1A]/80 border border-[#1E293B]/70 flex items-center justify-center px-6 overflow-hidden">
            <div className="w-full border-b border-dashed border-[#1E293B]" />
            <div className="absolute inset-0 flex items-center justify-center gap-2 pointer-events-none text-xs text-[#64748B] font-[family-name:var(--font-geist-mono)]">
              <Compass className="w-4 h-4 text-[#64748B]" />
              <span>Awaiting initial analyst video target to establish corridor bounds</span>
            </div>
          </div>
        ) : isSingleTarget ? (
          /* Single Target Runway */
          <div className="relative h-16 rounded-xl bg-[#0A0F1A] border border-[#1E293B] flex items-center justify-center px-6 overflow-hidden">
            <div className="w-full border-b border-dashed border-[#1E293B]" />
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="relative flex items-center gap-3 font-[family-name:var(--font-geist-mono)] bg-[#141B2D]/90 backdrop-blur-md px-5 py-2 rounded-xl border border-[#00D4AA]/30 shadow-lg shadow-black/40 z-10">
                <div className="relative flex items-center justify-center">
                  <div className="absolute w-6 h-6 rounded-full bg-[#00FFD0]/20 animate-ping" />
                  <div className="w-3.5 h-3.5 rounded-full bg-[#00FFD0] shadow-[0_0_12px_#00FFD0]" />
                </div>
                <span className="text-sm text-[#8B95A8]">
                  Target
                </span>
                <span className="text-lg font-black text-[#00FFD0]">
                  ${formatPrice(primaryTarget)}
                </span>
                <span className="text-[10px] text-[#8B95A8] font-normal px-2 py-0.5 rounded bg-[#0A0F1A] border border-[#1E293B]">
                  {singleChannelName || '1 Call'}
                </span>
              </div>
            </div>
          </div>
        ) : (
          /* Multi-Target Corridor */
          <>
            {/* Track label above */}
            <div className="relative h-6 text-[11px] font-[family-name:var(--font-geist-mono)]">
              <div
                className="absolute -translate-x-1/2 flex flex-col items-center transition-all duration-500"
                style={{ left: `clamp(28px, ${avgPos}%, calc(100% - 28px))` }}
              >
                <span className="text-[10px] uppercase font-bold text-[#00D4AA] tracking-wider flex items-center gap-0.5">
                  <Sparkles className="w-2.5 h-2.5" /> Average
                </span>
                <span className="font-black text-[#00FFD0] text-sm">${formatPrice(avgPrice)}</span>
              </div>
            </div>

            {/* Bar & Markers */}
            <div className="relative h-4 rounded-full bg-[#0A0F1A] border border-[#1E293B] shadow-inner flex items-center">
              {/* Filled Corridor Span edge-to-edge */}
              <div className="absolute inset-y-0.5 left-0 right-0 rounded-full bg-gradient-to-r from-[#FF4D6A]/50 via-[#F59E0B]/50 to-[#00D4AA]/70 opacity-90" />

              {/* Low Target Pin */}
              <div
                className="absolute w-2.5 h-2.5 rounded-full bg-[#FF4D6A] -translate-x-1/2 shadow-[0_0_8px_#FF4D6A] z-10"
                style={{ left: 'clamp(5px, 0%, calc(100% - 5px))' }}
                title={`Low: $${formatPrice(minPrice)}`}
              />

              {/* Consensus Target Pin */}
              <div
                className="absolute w-4 h-4 rounded-full bg-[#00FFD0] border-2 border-[#0A0F1A] -translate-x-1/2 shadow-[0_0_12px_#00FFD0] z-20 animate-pulse"
                style={{ left: `clamp(8px, ${avgPos}%, calc(100% - 8px))` }}
                title={`Consensus Target: $${formatPrice(avgPrice)}`}
              />

              {/* High Target Pin */}
              <div
                className="absolute w-2.5 h-2.5 rounded-full bg-[#00D4AA] -translate-x-1/2 shadow-[0_0_8px_#00D4AA] z-10"
                style={{ left: 'clamp(5px, 100%, calc(100% - 5px))' }}
                title={`High: $${formatPrice(maxPrice)}`}
              />
            </div>

            {/* Min, Spread, and Max bounds below track */}
            <div className="flex justify-between text-[11px] text-[#64748B] font-[family-name:var(--font-geist-mono)] pt-1">
              <div className="flex flex-col items-start">
                <span className="text-[9px] uppercase tracking-wider text-[#8B95A8]">Low</span>
                <span className="font-bold text-[#F1F5F9]">${formatPrice(minPrice)}</span>
              </div>
              <div className="flex flex-col items-center">
                <span className="text-[9px] uppercase tracking-wider text-[#64748B]">Spread</span>
                <span className="font-semibold text-[#8B95A8]">
                  +${formatPrice(spread)} ({spreadPct.toFixed(0)}%) • {count} Targets
                </span>
              </div>
              <div className="flex flex-col items-end">
                <span className="text-[9px] uppercase tracking-wider text-[#8B95A8]">High</span>
                <span className="font-bold text-[#F1F5F9]">${formatPrice(maxPrice)}</span>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
