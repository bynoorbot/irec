'use client'

import React from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { ConsensusStock, ConsensusSort, CallTier } from '@/lib/consensus-types'
import { ChannelAvatar } from '@/components/consensus/ConsensusChannelPicker'
import { ConsensusStockDetail } from '@/components/consensus/ConsensusStockDetail'
import { ConvictionMini, PulseBar, getSentimentBadgeClass, getSentimentLabel } from '@/components/TickerRow'

function tierOf(stock: ConsensusStock): CallTier {
  if (stock.call_tier) return stock.call_tier
  // Legacy pre-v3 payload (localStorage / 304): bucket by the old badge bands on the only score it has.
  const v = stock.net_call_score ?? stock.consensus_sentiment
  if (v >= 1.5) return 'strong_buy'
  if (v >= 0.5) return 'buy'
  if (v > -0.5) return 'neutral'
  if (v > -1.5) return 'sell'
  return 'strong_sell'
}

const TIER_SECTIONS: { tier: CallTier; label: string; className: string }[] = [
  { tier: 'strong_buy',  label: 'Strong Buy',  className: 'text-[#00D4AA]' },
  { tier: 'buy',         label: 'Buy',         className: 'text-[#00D4AA]' },
  { tier: 'neutral',     label: 'Neutral',     className: 'text-[#8B95A8]' },
  { tier: 'sell',        label: 'Sell',        className: 'text-[#FF4D6A]' },
  { tier: 'strong_sell', label: 'Strong Sell', className: 'text-[#FF4D6A]' },
]

interface ConsensusLeaderboardProps {
  results: ConsensusStock[]
  sort: ConsensusSort
  selectedCount: number
  expandedTicker: string | null
  onToggleExpand: (ticker: string) => void
}

export function ConsensusLeaderboard({
  results,
  sort,
  selectedCount,
  expandedTicker,
  onToggleExpand,
}: ConsensusLeaderboardProps) {
  if (results.length === 0) {
    return null
  }

  const rankNote =
    sort === 'agreement'
      ? 'Strong Buy first, then Buy, Neutral, Sell, Strong Sell. Equal buy and sell calls cancel — one call per channel. Inside each tier, tightest scores first.'
      : 'Strong Buy first, then Buy, Neutral, Sell, Strong Sell. Equal buy and sell calls cancel — one call per channel. Inside each tier, the best shared calls come first.'

  const sections = TIER_SECTIONS
    .map((s) => ({ ...s, stocks: results.filter((stock) => tierOf(stock) === s.tier) }))
    .filter((section) => section.stocks.length > 0)
  const showSides = sections.length > 1

  return (
    <div className="w-full min-w-0 max-w-full space-y-4">
      <p className="px-0.5 text-[11px] leading-relaxed text-[#64748B] font-[family-name:var(--font-geist-mono)]">
        {rankNote}
      </p>

      {/* ─── Desktop Table View (≥1280px) ─── */}
      <div className="hidden xl:block w-full min-w-0 max-w-full rounded-2xl border border-[#1E293B] bg-[#141B2D]/40 overflow-hidden shadow-2xl">
        <div className="overflow-x-auto w-full min-w-0 max-w-full">
          <table className="w-full text-left border-collapse text-xs font-[family-name:var(--font-geist-mono)]">
            <thead>
              <tr className="border-b border-[#1E293B] bg-[#0A0F1A]/90 text-[#64748B] uppercase tracking-wider text-[10px]">
                <th className="py-3.5 px-4 w-12 text-center">#</th>
                <th className="py-3.5 px-4">Ticker</th>
                <th className="py-3.5 px-4">Direction</th>
                <th
                  className={`py-3.5 px-4 ${sort === 'agreement' ? 'text-[#00D4AA]' : 'opacity-60'}`}
                  aria-sort={sort === 'agreement' ? 'descending' : undefined}
                >
                  Agreement
                </th>
                <th className="py-3.5 px-4">Channels</th>
                <th className="py-3.5 px-4">Sentiment</th>
                <th className="py-3.5 px-4">Conviction</th>
                <th
                  className={`py-3.5 px-4 ${sort === 'quality' ? 'text-[#00D4AA]' : 'opacity-60'}`}
                  aria-sort={sort === 'quality' ? 'descending' : undefined}
                >
                  Quality Score
                </th>
                <th className="py-3.5 px-4">Dissent / Consensus</th>
                <th className="py-3.5 px-4 text-right w-16">
                  <span className="sr-only">Expand</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E293B]/50 text-[#C8D1DE]">
              {sections.map((section) => (
                <React.Fragment key={section.tier}>
                  {showSides && (
                    <tr className="bg-[#0A0F1A]/80">
                      <td
                        colSpan={10}
                        className={`px-4 py-2 text-[10px] font-bold uppercase tracking-wider ${section.className}`}
                      >
                        {section.label}
                        <span className="ml-2 font-normal text-[#64748B]">{section.stocks.length}</span>
                      </td>
                    </tr>
                  )}
                  {section.stocks.map((stock, idx) => {
                const isExpanded = expandedTicker === stock.ticker
                const isAgreementPrimary = sort === 'agreement'
                const isQualityPrimary = sort === 'quality'
                const directionColor = stock.direction === 'BUY' ? 'text-[#00D4AA]' : 'text-[#FF4D6A]'
                const displayScore = stock.net_call_score ?? stock.consensus_sentiment

                return (
                  <React.Fragment key={stock.ticker}>
                    <tr
                      onClick={() => onToggleExpand(stock.ticker)}
                      className={`hover:bg-[#141B2D] transition-colors cursor-pointer group ${
                        isExpanded ? 'bg-[#141B2D]/90' : ''
                      }`}
                      aria-expanded={isExpanded}
                      aria-controls={`detail-${stock.ticker}`}
                    >
                      {/* Rank */}
                      <td className="py-4 px-4 text-center font-bold text-[#64748B]">
                        #{idx + 1}
                      </td>

                      {/* Ticker + Name */}
                      <td className="py-4 px-4 whitespace-nowrap">
                        <div className="flex flex-col">
                          <span className="font-bold text-[#F1F5F9] group-hover:text-[#00D4AA] transition-colors text-sm font-[family-name:var(--font-geist-mono)] tracking-wider">
                            {stock.ticker}
                          </span>
                          <span className="text-[11px] text-[#8B95A8] truncate max-w-[150px] font-[family-name:var(--font-geist-sans)]">
                            {stock.stock_name}
                          </span>
                        </div>
                      </td>

                      {/* Direction */}
                      <td className="py-4 px-4 whitespace-nowrap">
                        <span className={getSentimentBadgeClass(displayScore)}>
                          {getSentimentLabel(displayScore)}
                        </span>
                      </td>

                      {/* Agreement Bar + % */}
                      <td className={`py-4 px-4 whitespace-nowrap ${isAgreementPrimary ? 'opacity-100' : 'opacity-60'}`}>
                        <div className="flex items-center gap-2 min-w-[110px]">
                          <div
                            className="relative flex-1 h-2 rounded-full bg-[#1E293B] overflow-hidden"
                            role="img"
                            aria-label={`Agreement ${stock.agreement_pct} percent`}
                          >
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${stock.agreement_pct}%`,
                                backgroundColor: stock.direction === 'BUY' ? 'var(--aura-bull)' : 'var(--aura-bear)',
                              }}
                            />
                          </div>
                          <span className="font-bold text-xs text-[#F1F5F9] font-mono shrink-0">
                            {stock.agreement_pct}%
                          </span>
                        </div>
                      </td>

                      {/* Channels Avatars + Count */}
                      <td className="py-4 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <div className="flex -space-x-1.5 overflow-hidden">
                            {stock.channels.slice(0, 4).map((ch) => (
                              <ChannelAvatar
                                key={ch.channel_id}
                                channelId={ch.channel_id}
                                channelName={ch.channel_name}
                                thumbnailUrl={ch.channel_thumbnail_url}
                                size={22}
                              />
                            ))}
                          </div>
                          <span className="text-[11px] text-[#8B95A8] font-mono">
                            {stock.channel_count}/{selectedCount}
                          </span>
                        </div>
                      </td>

                      {/* Sentiment */}
                      <td className="py-4 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className={`font-bold ${directionColor} min-w-[42px]`}>
                            {displayScore > 0
                              ? `+${displayScore.toFixed(2)}`
                              : displayScore.toFixed(2)}
                          </span>
                          <div className="w-14">
                            <PulseBar value={displayScore} isTop={idx === 0} />
                          </div>
                        </div>
                      </td>

                      {/* Conviction */}
                      <td className="py-4 px-4 whitespace-nowrap">
                        <ConvictionMini score={stock.avg_conviction} />
                      </td>

                      {/* Quality Score */}
                      <td className={`py-4 px-4 whitespace-nowrap ${isQualityPrimary ? 'opacity-100' : 'opacity-60'}`}>
                        <div className="flex items-center gap-1">
                          <span className={`font-black text-sm ${directionColor}`}>
                            {stock.quality_score}
                          </span>
                          <span className="text-[10px] text-[#64748B]">/100</span>
                        </div>
                      </td>

                      {/* Dissent Chips */}
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-1.5 flex-wrap max-w-xs">
                          {stock.channel_count === 1 ? (
                            <span className="text-[10px] font-mono text-[#F59E0B] px-2 py-0.5 rounded bg-[#F59E0B]/10 border border-[#F59E0B]/20">
                              Single channel — no cross-check
                            </span>
                          ) : stock.dissent.length === 0 ? (
                            <span className="text-[10px] font-mono text-[#00D4AA] px-2 py-0.5 rounded bg-[#00D4AA]/10 border border-[#00D4AA]/20">
                              Unanimous across {stock.channel_count} channels
                            </span>
                          ) : (
                            stock.dissent.map((d) => {
                              const vote = getSentimentLabel(d.sentiment)
                              const voteTone =
                                d.sentiment >= 0.5
                                  ? 'bg-[#00D4AA]/10 border-[#00D4AA]/20 text-[#00D4AA]'
                                  : d.sentiment <= -0.5
                                    ? 'bg-[#FF4D6A]/10 border-[#FF4D6A]/20 text-[#FF4D6A]'
                                    : 'bg-[#8B95A8]/10 border-[#8B95A8]/20 text-[#8B95A8]'
                              return (
                                <span
                                  key={d.channel_id}
                                  title={d.channel_name}
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border ${voteTone}`}
                                  aria-label={`${d.channel_name} ${vote}`}
                                >
                                  <span className="truncate max-w-[80px] font-sans">{d.channel_name}</span>
                                  <span className="font-mono">{vote}</span>
                                </span>
                              )
                            })
                          )}
                        </div>
                      </td>

                      {/* Expand Toggle */}
                      <td className="py-4 px-4 text-right">
                        <button
                          type="button"
                          className="p-1.5 rounded-lg text-[#64748B] group-hover:text-[#00D4AA] transition-colors focus-visible:ring-2 focus-visible:ring-[#00D4AA] outline-none"
                          aria-label={isExpanded ? `Collapse ${stock.ticker}` : `Expand ${stock.ticker}`}
                        >
                          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                      </td>
                    </tr>

                    {/* Desktop Inline Expanded Row */}
                    {isExpanded && (
                      <tr id={`detail-${stock.ticker}`}>
                        <td colSpan={10} className="p-0 border-b border-[#1E293B]/70">
                          <ConsensusStockDetail stock={stock} />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                )
                  })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ─── Mobile/Tablet Card List (<1280px) ─── */}
      <div className="xl:hidden flex flex-col gap-3 w-full min-w-0 max-w-full">
        {sections.map((section) => (
          <React.Fragment key={section.tier}>
            {showSides && (
              <div className={`px-0.5 text-[10px] font-bold uppercase tracking-wider ${section.className}`}>
                {section.label}
                <span className="ml-2 font-normal text-[#64748B]">{section.stocks.length}</span>
              </div>
            )}
            {section.stocks.map((stock, idx) => {
          const isExpanded = expandedTicker === stock.ticker
          const directionColor = stock.direction === 'BUY' ? 'text-[#00D4AA]' : 'text-[#FF4D6A]'
          const displayScore = stock.net_call_score ?? stock.consensus_sentiment

          return (
            <div
              key={stock.ticker}
              className={`w-full min-w-0 max-w-full rounded-2xl border border-[#1E293B] bg-[#141B2D]/60 overflow-hidden shadow-lg transition-all ${
                isExpanded ? 'border-[#00D4AA]/40' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => onToggleExpand(stock.ticker)}
                className="w-full min-w-0 max-w-full text-left p-4 flex flex-col gap-3 min-h-[44px] focus-visible:ring-2 focus-visible:ring-[#00D4AA] outline-none"
                aria-expanded={isExpanded}
                aria-controls={`mobile-detail-${stock.ticker}`}
              >
                {/* Header: Rank, Ticker, Name, Direction */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span className="text-xs font-mono font-bold text-[#64748B]">#{idx + 1}</span>
                    <span className="font-mono text-xl font-black text-[#F1F5F9] tracking-wider">
                      {stock.ticker}
                    </span>
                    <span className="text-xs text-[#8B95A8] truncate max-w-[120px] font-sans">
                      {stock.stock_name}
                    </span>
                  </div>

                  <span className={getSentimentBadgeClass(displayScore)}>
                    {getSentimentLabel(displayScore)}
                  </span>
                </div>

                {/* Agreement Bar Row */}
                <div className="flex flex-col gap-1 w-full">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-[#8B95A8] uppercase text-[10px] tracking-wider font-bold">
                      Agreement
                    </span>
                    <span className="font-bold text-[#F1F5F9]">{stock.agreement_pct}%</span>
                  </div>
                  <div
                    className="relative w-full h-2 rounded-full bg-[#1E293B] overflow-hidden"
                    role="img"
                    aria-label={`Agreement ${stock.agreement_pct} percent`}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${stock.agreement_pct}%`,
                        backgroundColor: stock.direction === 'BUY' ? 'var(--aura-bull)' : 'var(--aura-bear)',
                      }}
                    />
                  </div>
                </div>

                {/* Metrics Grid */}
                <div className="grid grid-cols-3 gap-2 pt-1 border-t border-[#1E293B]/40 text-xs font-mono">
                  <div>
                    <span className="text-[9px] uppercase tracking-wider text-[#8B95A8] block">Channels</span>
                    <span className="font-bold text-[#F1F5F9] text-xs">
                      {stock.channel_count}/{selectedCount}
                    </span>
                  </div>

                  <div>
                    <span className="text-[9px] uppercase tracking-wider text-[#8B95A8] block">Conviction</span>
                    <ConvictionMini score={stock.avg_conviction} />
                  </div>

                  <div>
                    <span className="text-[9px] uppercase tracking-wider text-[#8B95A8] block">Quality</span>
                    <span className={`font-black text-xs ${directionColor}`}>
                      {stock.quality_score}
                      <span className="text-[9px] text-[#64748B] font-normal">/100</span>
                    </span>
                  </div>
                </div>

                {/* Dissent Summary */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                    {stock.channel_count === 1 ? (
                      <span className="text-[10px] font-mono text-[#F59E0B] px-2 py-0.5 rounded bg-[#F59E0B]/10 border border-[#F59E0B]/20">
                        Single channel — no cross-check
                      </span>
                    ) : stock.dissent.length === 0 ? (
                      <span className="text-[10px] font-mono text-[#00D4AA] px-2 py-0.5 rounded bg-[#00D4AA]/10 border border-[#00D4AA]/20">
                        Unanimous across {stock.channel_count} channels
                      </span>
                    ) : (
                      stock.dissent.slice(0, 2).map((d) => {
                        const vote = getSentimentLabel(d.sentiment)
                        const voteTone =
                          d.sentiment >= 0.5
                            ? 'text-[#00D4AA] bg-[#00D4AA]/10 border-[#00D4AA]/20'
                            : d.sentiment <= -0.5
                              ? 'text-[#FF4D6A] bg-[#FF4D6A]/10 border-[#FF4D6A]/20'
                              : 'text-[#8B95A8] bg-[#8B95A8]/10 border-[#8B95A8]/20'
                        return (
                          <span
                            key={d.channel_id}
                            title={d.channel_name}
                            aria-label={`${d.channel_name} ${vote}`}
                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded border truncate max-w-[140px] ${voteTone}`}
                          >
                            {d.channel_name} · {vote}
                          </span>
                        )
                      })
                    )}
                    {stock.dissent.length > 2 && (
                      <span className="text-[10px] font-mono text-[#8B95A8]">
                        +{stock.dissent.length - 2} more
                      </span>
                    )}
                  </div>

                  <span className="text-[#00D4AA] text-xs font-mono font-bold flex items-center gap-0.5 shrink-0">
                    <span>{isExpanded ? 'Less' : 'More'}</span>
                    {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </span>
                </div>
              </button>

              {/* Mobile Accordion Region */}
              {isExpanded && (
                <div id={`mobile-detail-${stock.ticker}`}>
                  <ConsensusStockDetail stock={stock} />
                </div>
              )}
            </div>
          )
            })}
          </React.Fragment>
        ))}
      </div>
    </div>
  )
}
