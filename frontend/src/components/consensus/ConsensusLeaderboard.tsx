'use client'

import React from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { ConsensusStock, ConsensusSort, CallTier } from '@/lib/consensus-types'
import { ChannelAvatar } from '@/components/consensus/ConsensusChannelPicker'
import { ConsensusStockDetail } from '@/components/consensus/ConsensusStockDetail'
import { ConvictionMini, PulseBar, getSentimentBadgeClass, getSentimentLabel } from '@/components/TickerRow'

function agreeingVideos(stock: ConsensusStock): number {
  if (typeof stock.agreeing_video_count === 'number') return stock.agreeing_video_count
  // Pre-v4 cached payload: estimate from channels that agree with the direction.
  return stock.channels.filter((c) => c.stance === 'agree').reduce((sum, c) => sum + c.mention_count, 0)
}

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

  const isVideosSort = sort === 'videos'
  const rankTieBreak =
    sort === 'videos'
      ? 'Ties: more channels first, then stronger average call, then conviction. The Strong Buy / Buy tier is shown as a badge, but does not decide this order.'
      : sort === 'agreement'
        ? 'Inside a tier: tightest agreement first, then more channels, then stronger average.'
        : 'Inside a tier: highest Quality Score first — conviction, agreement, recency and momentum. More channels help Quality, but never lift a stock into a higher tier.'

  const sections = isVideosSort
    ? [{ tier: 'videos' as const, label: '', className: '', stocks: results }]
    : TIER_SECTIONS.map((s) => ({ ...s, stocks: results.filter((stock) => tierOf(stock) === s.tier) })).filter(
        (section) => section.stocks.length > 0
      )
  const showSides = !isVideosSort && sections.length > 1

  return (
    <div className="w-full min-w-0 max-w-full space-y-4">
      <div className="px-0.5 text-[11px] leading-relaxed text-[#64748B] font-[family-name:var(--font-geist-mono)]">
        {isVideosSort ? (
          <>
            <p>
              <span className="font-bold text-[#8B95A8]">How this is ordered — by agreeing videos.</span>{' '}
              An agreeing video is one whose call is on the stock&apos;s side: Buy or Strong Buy for a buy stock,
              Sell or Strong Sell for a sell stock. Dissenting and neutral videos do not count. Most agreeing
              videos first, regardless of tier.
            </p>
            <p className="mt-1">
              So a stock with 8 agreeing videos now ranks above one with 2, even if the 2 have the stronger
              average call. {rankTieBreak}
            </p>
          </>
        ) : (
          <>
            <p>
              <span className="font-bold text-[#8B95A8]">How this is ordered — by average call, not headcount.</span>{' '}
              One call per channel (extra videos from the same channel are averaged first, then trust-weighted):
              average ≥ +1.50 is Strong Buy, +0.50 to +1.49 is Buy, then Neutral, Sell, Strong Sell. Tiers never mix,
              and equal buy/sell calls cancel.
            </p>
            <p className="mt-1">
              So 2 channels at +2.00 (average +2.00, Strong Buy) rank above 8 channels averaging +1.20 (Buy) — the
              8-channel stock is broader, not stronger. Switch to “Most agreeing videos” to rank by breadth instead.{' '}
              {rankTieBreak}
            </p>
          </>
        )}
      </div>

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
                <th
                  className={`py-3.5 px-4 ${sort === 'videos' ? 'text-[#00D4AA]' : 'opacity-60'}`}
                  aria-sort={sort === 'videos' ? 'descending' : undefined}
                  title="Videos whose call matches the stock's direction (Buy/Strong Buy, or Sell/Strong Sell)"
                >
                  Agreeing Videos
                </th>
                <th className="py-3.5 px-4">Channels</th>
                <th className="py-3.5 px-4" title="Trust-weighted average call per channel (-2 to +2). This average — not the number of channels — sets the Strong Buy / Buy tier.">
                  Avg Call
                </th>
                <th className="py-3.5 px-4">Conviction</th>
                <th
                  className={`py-3.5 px-4 ${sort === 'quality' ? 'text-[#00D4AA]' : 'opacity-60'}`}
                  aria-sort={sort === 'quality' ? 'descending' : undefined}
                >
                  Quality Score
                </th>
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

                      {/* Agreeing Videos */}
                      <td className={`py-4 px-4 whitespace-nowrap ${isVideosSort ? 'opacity-100' : 'opacity-60'}`}>
                        <div className="flex items-baseline gap-1">
                          <span className={`font-black text-sm ${directionColor}`}>{agreeingVideos(stock)}</span>
                          <span className="text-[10px] text-[#64748B]">of {stock.mention_count} videos</span>
                        </div>
                      </td>

                      {/* Channels: who called it, and how each channel called it */}
                      <td className="py-4 px-4">
                        <div className="flex min-w-[240px] max-w-[320px] flex-col gap-1.5">
                          <div className="flex flex-wrap items-baseline gap-x-1.5 text-[11px]">
                            <span className="text-sm font-bold text-[#F1F5F9]">
                              {stock.channel_count}
                            </span>
                            <span className="text-[#8B95A8]">
                              of {selectedCount} channel{selectedCount === 1 ? '' : 's'}
                            </span>
                            {stock.channel_count === 1 ? (
                              selectedCount > 1 ? (
                                <span className="font-bold text-[#F59E0B]">· single channel, no cross-check</span>
                              ) : null
                            ) : stock.dissent.length === 0 ? (
                              <span className="font-bold text-[#00D4AA]">· unanimous</span>
                            ) : (
                              <span className="font-bold text-[#FF4D6A]">
                                · {stock.dissent.length} not agreeing
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            {stock.channels.slice(0, 4).map((ch) => {
                              const call = getSentimentLabel(ch.sentiment)
                              const callTone =
                                ch.sentiment >= 0.5
                                  ? 'text-[#00D4AA]'
                                  : ch.sentiment <= -0.5
                                    ? 'text-[#FF4D6A]'
                                    : 'text-[#8B95A8]'
                              return (
                                <span
                                  key={ch.channel_id}
                                  title={`${ch.channel_name} — ${call} (${ch.sentiment > 0 ? '+' : ''}${ch.sentiment.toFixed(2)})`}
                                  className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#1E293B] bg-[#0A0F1A]/70 py-0.5 pl-0.5 pr-2 text-[10px]"
                                >
                                  <ChannelAvatar
                                    channelId={ch.channel_id}
                                    channelName={ch.channel_name}
                                    thumbnailUrl={ch.channel_thumbnail_url}
                                    size={18}
                                  />
                                  <span className="max-w-[90px] truncate font-[family-name:var(--font-geist-sans)] text-[#C8D1DE]">
                                    {ch.channel_name}
                                  </span>
                                  <span className={`shrink-0 font-bold ${callTone}`}>{call}</span>
                                </span>
                              )
                            })}
                            {stock.channels.length > 4 && (
                              <span className="text-[10px] font-bold text-[#8B95A8]">
                                +{stock.channels.length - 4} more
                              </span>
                            )}
                          </div>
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
                <div className="grid grid-cols-4 gap-2 pt-1 border-t border-[#1E293B]/40 text-xs font-mono">
                  <div>
                    <span className="text-[9px] uppercase tracking-wider text-[#8B95A8] block">Agreeing Videos</span>
                    <span className={`font-black text-xs ${directionColor}`}>
                      {agreeingVideos(stock)}
                      <span className="text-[9px] text-[#64748B] font-normal">/{stock.mention_count}</span>
                    </span>
                  </div>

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
                      selectedCount > 1 ? (
                        <span className="text-[10px] font-mono text-[#F59E0B] px-2 py-0.5 rounded bg-[#F59E0B]/10 border border-[#F59E0B]/20">
                          Single channel — no cross-check
                        </span>
                      ) : null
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
