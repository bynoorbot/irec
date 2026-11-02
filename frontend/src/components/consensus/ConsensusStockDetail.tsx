'use client'

import React from 'react'
import Link from 'next/link'
import { ExternalLink, Video, ChevronRight } from 'lucide-react'
import { ConsensusStock } from '@/lib/consensus-types'
import { ChannelAvatar } from '@/components/consensus/ConsensusChannelPicker'
import { ConvictionMini } from '@/components/TickerRow'
import { formatRelativeTime } from '@/lib/utils'

interface ConsensusStockDetailProps {
  stock: ConsensusStock
}

export function ConsensusStockDetail({ stock }: ConsensusStockDetailProps) {
  return (
    <div
      role="region"
      aria-label={`${stock.ticker} breakdown and details`}
      className="p-4 md:p-6 bg-[#0A0F1A]/90 border-t border-[#1E293B]/70 flex flex-col gap-6 animate-fade-up text-xs font-[family-name:var(--font-geist-sans)]"
    >
      {/* 1. Channel Breakdown Table */}
      <div className="flex flex-col gap-2.5">
        <h4 className="text-[10px] uppercase tracking-wider font-bold text-[#64748B] font-[family-name:var(--font-geist-mono)]">
          Channel Breakdown ({stock.channels.length} Analyst{stock.channels.length > 1 ? 's' : ''})
        </h4>

        <div className="rounded-xl border border-[#1E293B] bg-[#141B2D]/60 overflow-hidden overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1E293B] bg-[#0A0F1A]/70 text-[#64748B] text-[10px] font-[family-name:var(--font-geist-mono)] uppercase tracking-wider">
                <th className="py-2.5 px-3">Analyst</th>
                <th className="py-2.5 px-3">Stance</th>
                <th className="py-2.5 px-3">Sentiment</th>
                <th className="py-2.5 px-3">Conviction</th>
                <th className="py-2.5 px-3 text-right">Calls in Scope</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E293B]/40 font-[family-name:var(--font-geist-mono)]">
              {stock.channels.map((ch) => {
                const stanceBg =
                  ch.stance === 'agree'
                    ? 'bg-[#00D4AA]/10 border-[#00D4AA]/30 text-[#00D4AA]'
                    : ch.stance === 'dissent'
                      ? 'bg-[#FF4D6A]/10 border-[#FF4D6A]/20 text-[#FF4D6A]'
                      : 'bg-[#8B95A8]/10 border-[#8B95A8]/20 text-[#8B95A8]'

                const stanceLabel =
                  ch.stance === 'agree' ? 'Agree' : ch.stance === 'dissent' ? 'Dissent' : 'Neutral'

                return (
                  <tr key={ch.channel_id} className="hover:bg-[#141B2D] transition-colors">
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <Link
                        href={`/channel?id=${ch.channel_id}&name=${encodeURIComponent(ch.channel_name)}`}
                        className="flex items-center gap-2 group hover:text-[#00D4AA] transition-colors"
                      >
                        <ChannelAvatar
                          channelId={ch.channel_id}
                          channelName={ch.channel_name}
                          thumbnailUrl={ch.channel_thumbnail_url}
                          size={22}
                        />
                        <span className="font-bold text-[#F1F5F9] group-hover:text-[#00D4AA] text-xs font-[family-name:var(--font-geist-sans)]">
                          {ch.channel_name}
                        </span>
                        <span className="text-[10px] text-[#8B95A8]">
                          {ch.trust_weight ? ch.trust_weight.toFixed(1) : '1.0'}×
                        </span>
                      </Link>
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border uppercase tracking-wider ${stanceBg}`}>
                        {stanceLabel}
                      </span>
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`font-bold ${
                          ch.sentiment > 0
                            ? 'text-[#00D4AA]'
                            : ch.sentiment < 0
                              ? 'text-[#FF4D6A]'
                              : 'text-[#8B95A8]'
                        }`}
                      >
                        {ch.sentiment > 0 ? `+${ch.sentiment.toFixed(2)}` : ch.sentiment.toFixed(2)}
                      </span>
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <ConvictionMini score={ch.conviction} />
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap text-right text-[#8B95A8]">
                      {ch.mention_count} {ch.mention_count === 1 ? 'call' : 'calls'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 2. Best Source Video */}
      {stock.best_source_video && (
        <div className="flex flex-col gap-2">
          <h4 className="text-[10px] uppercase tracking-wider font-bold text-[#64748B] font-[family-name:var(--font-geist-mono)]">
            Anchor Video
          </h4>
          <Link
            href={`/video?id=${stock.best_source_video.youtube_video_id}`}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#141B2D]/60 border border-[#1E293B] hover:border-[#00D4AA]/40 transition-all group"
          >
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <div className="p-2 rounded-lg bg-[#00D4AA]/10 text-[#00D4AA] shrink-0">
                <Video className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-bold text-[#F1F5F9] group-hover:text-[#00D4AA] transition-colors truncate text-xs sm:text-sm">
                  {stock.best_source_video.title || 'Source Video Analysis'}
                </div>
                <div className="flex items-center gap-2 mt-0.5 text-[11px] text-[#8B95A8] font-[family-name:var(--font-geist-mono)]">
                  <span className="font-medium text-[#C8D1DE]">
                    {stock.best_source_video.channel_name}
                  </span>
                  <span>•</span>
                  <span>{formatRelativeTime(stock.best_source_video.published_at)}</span>
                </div>
              </div>
            </div>

            <span className="text-[#00D4AA] text-xs font-mono font-bold flex items-center gap-1 shrink-0 self-end sm:self-auto">
              <span>Watch</span>
              <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
            </span>
          </Link>
        </div>
      )}

      {/* 3. Why Bullets */}
      {stock.why_bullets.length > 0 && (
        <div className="flex flex-col gap-2">
          <h4 className="text-[10px] uppercase tracking-wider font-bold text-[#64748B] font-[family-name:var(--font-geist-mono)]">
            Consensus Signal
          </h4>
          <ul className="flex flex-col gap-1.5 list-none">
            {stock.why_bullets.map((bullet, idx) => (
              <li key={idx} className="flex items-start gap-2 text-xs text-[#C8D1DE]">
                <span className="text-[#00D4AA] font-bold mt-0.5">•</span>
                <span>{bullet}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 4. Action: View Ticker Dossier */}
      <div className="pt-2 flex items-center justify-between border-t border-[#1E293B]/40">
        <span className="text-[11px] font-mono text-[#8B95A8]">
          Aura Composite: {stock.quality_score}/100
        </span>
        <Link
          href={`/ticker?s=${stock.ticker}`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00D4AA]/10 border border-[#00D4AA]/30 text-xs font-bold text-[#00D4AA] hover:bg-[#00D4AA]/20 transition-all"
        >
          <span>View {stock.ticker} Dossier</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </Link>
      </div>
    </div>
  )
}
