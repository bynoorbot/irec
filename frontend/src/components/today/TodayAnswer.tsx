'use client'

import { useCallback, useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronUp, AlertTriangle } from 'lucide-react'
import { Play } from '@/lib/types'
import { filterTopBuyPlays } from '@/lib/alpha-ranking'
import { formatRelativeTime, normalizeAvgConviction100 } from '@/lib/utils'

const MONO = 'font-[family-name:var(--font-geist-mono)]'

function isHighConviction(p: Play): boolean {
  return p.signal_tier ? p.signal_tier === 'strong' : p.aura_score >= 50
}

function isFormingBuy(p: Play): boolean {
  if (p.direction !== 'BUY') return false
  if (p.signal_tier === 'emerging') return true
  if (!p.signal_tier && p.aura_score >= 35 && p.aura_score < 50) return true
  return false
}

export function cleanRowCatalyst(play: Play): string {
  let cleanCatalyst = (play.top_catalyst || '').trim()
  if (
    !cleanCatalyst ||
    cleanCatalyst.length < 15 ||
    cleanCatalyst.toLowerCase().includes('no catalyst notes')
  ) {
    if (play.why_bullets && play.why_bullets.length > 0) {
      cleanCatalyst = play.why_bullets[0].trim()
    } else {
      return 'High-conviction bullish consensus.'
    }
  }
  cleanCatalyst = cleanCatalyst.replace(/[,;—\-\s]+$/, '')
  if (!cleanCatalyst.endsWith('.')) {
    cleanCatalyst += '.'
  }
  return cleanCatalyst
}

type MoodResult = {
  word: string | null
  color: string
  buyCount: number
  sellCount: number
  buyShare: number
  sellShare: number
  showBar: boolean
  line2: string
}

function computeMood(plays: Play[]): MoodResult {
  const hc = plays.filter(isHighConviction)
  const buyCount = hc.filter((p) => p.direction === 'BUY').length
  const sellCount = hc.filter((p) => p.direction === 'SELL').length
  const total = buyCount + sellCount

  if (total === 0) {
    return {
      word: null,
      color: '#A9B4C6',
      buyCount: 0,
      sellCount: 0,
      buyShare: 0,
      sellShare: 0,
      showBar: false,
      line2: 'No high-conviction tape today.',
    }
  }

  const buyRatio = buyCount / total
  let word: string
  let color: string

  if (buyRatio >= 0.8) {
    word = 'extremely bullish'
    color = '#00FFD0'
  } else if (buyRatio > 0.55) {
    word = 'bullish'
    color = '#00D4AA'
  } else if (buyRatio <= 0.2) {
    word = 'extremely bearish'
    color = '#FF1744'
  } else if (buyRatio < 0.45) {
    word = 'bearish'
    color = '#FF4D6A'
  } else {
    word = 'mixed'
    color = '#A9B4C6'
  }

  const buyShare = (buyCount / total) * 100
  const sellShare = (sellCount / total) * 100

  return {
    word,
    color,
    buyCount,
    sellCount,
    buyShare,
    sellShare,
    showBar: true,
    line2: `The 30-day tape is ${word}, with ${buyCount} buys and ${sellCount} sells.`,
  }
}

function AnswerSkeleton() {
  return (
    <section className="mb-10 animate-pulse motion-reduce:animate-none">
      <div className="h-10 w-56 bg-[#1E293B] rounded mb-4" />
      <div className="h-4 w-full max-w-md bg-[#1E293B]/70 rounded mb-2" />
      <div className="h-4 w-full max-w-lg bg-[#1E293B]/50 rounded mb-6" />
      <div className="space-y-0 border-t border-[#1E293B]">
        {[1, 2, 3].map((i) => (
          <div key={i} className="flex gap-4 py-5 border-b border-[rgba(255,255,255,0.08)]">
            <div className="h-6 w-8 bg-[#1E293B] rounded shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-5 w-24 bg-[#1E293B] rounded" />
              <div className="h-3 w-40 bg-[#1E293B]/60 rounded" />
              <div className="h-3 w-full bg-[#1E293B]/40 rounded" />
            </div>
            <div className="h-8 w-14 bg-[#1E293B] rounded shrink-0" />
          </div>
        ))}
      </div>
    </section>
  )
}

function BuyRow({
  play,
  rank,
  expanded,
  onToggle,
}: {
  play: Play
  rank: number
  expanded: boolean
  onToggle: () => void
}) {
  const rankStr = String(rank).padStart(2, '0')
  const rankColor = rank === 1 ? '#00D4AA' : '#8E9BB0'
  const sentence = cleanRowCatalyst(play)
  const channelLabel =
    play.analyst_count === 1 ? '1 channel' : `${play.analyst_count} channels`

  const quotes = (play.catalysts || [])
    .filter((c) => c.notes && c.notes.trim().length > 0)
    .slice(0, 3)

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onToggle()
    }
  }

  return (
    <div className="border-b border-[rgba(255,255,255,0.08)]">
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={onToggle}
        onKeyDown={onKeyDown}
        className="w-full text-left py-5 md:py-6 flex gap-3 md:gap-5 items-start cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#00D4AA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0F1A] rounded-sm"
      >
        <span
          className={`${MONO} text-sm md:text-base font-bold shrink-0 pt-1 tabular-nums`}
          style={{ color: rankColor }}
        >
          {rankStr}
        </span>

        <div className="flex-1 min-w-0 grid grid-cols-1 md:grid-cols-[minmax(0,7rem)_1fr] gap-2 md:gap-6">
          <div className="min-w-0">
            <span className={`${MONO} text-[1.55rem] md:text-[1.7rem] font-bold text-[#F1F5F9] leading-tight block`}>
              {play.ticker}
            </span>
            <span className="text-sm text-[#A9B4C6] truncate block" title={play.stock_name}>
              {play.stock_name}
            </span>
          </div>
          <p className="text-sm md:text-[15px] text-[#E6EDF6] leading-relaxed min-w-0">{sentence}</p>
        </div>

        <div className="shrink-0 text-right pl-2">
          <span className={`${MONO} text-xl md:text-2xl font-bold text-[#7DFFD8] tabular-nums`}>
            {play.agreement_pct}%
          </span>
          <p className="text-[11px] text-[#A9B4C6] mt-0.5">{channelLabel}</p>
        </div>
      </div>

      {expanded && (
        <div className="pb-6 pl-10 md:pl-14 pr-2 md:pr-4 -mt-2">
          <div className="flex flex-wrap gap-8 md:gap-12 mb-6">
            <div>
              <p className={`${MONO} text-lg font-bold text-[#00D4AA]`}>{play.aura_score}</p>
              <p className="text-[11px] text-[#A9B4C6] mt-1">Aura</p>
            </div>
            <div>
              <p className={`${MONO} text-lg font-bold text-[#F1F5F9]`}>
                {Math.round(normalizeAvgConviction100(play.avg_conviction))}
              </p>
              <p className="text-[11px] text-[#A9B4C6] mt-1">Conviction</p>
            </div>
            <div>
              <p className={`${MONO} text-lg font-bold text-[#F1F5F9]`}>
                {play.avg_target_price !== null
                  ? `$${Math.round(play.avg_target_price)}`
                  : '—'}
              </p>
              <p className="text-[11px] text-[#A9B4C6] mt-1">Target</p>
            </div>
          </div>

          {quotes.length > 0 && (
            <div className="space-y-4 mb-6 max-w-3xl">
              {quotes.map((c, i) => (
                <figure key={`${c.youtube_video_id}-${i}`}>
                  <blockquote className="text-sm text-[#E6EDF6] leading-relaxed">{c.notes}</blockquote>
                  <figcaption className="text-xs mt-1.5">
                    <span className="text-[#00D4AA]">{c.channel_name}</span>
                    <span className="text-[#8E9BB0]">, {formatRelativeTime(c.published_at)}</span>
                  </figcaption>
                </figure>
              ))}
            </div>
          )}

          <Link
            href={`/ticker?s=${play.ticker}`}
            onClick={(e) => e.stopPropagation()}
            className="text-sm text-[#00D4AA] hover:text-[#00FFD0] underline underline-offset-2"
          >
            Full page
          </Link>
        </div>
      )}
    </div>
  )
}

export interface TodayAnswerProps {
  plays: Play[]
  loading: boolean
  error: string | null
}

export default function TodayAnswer({ plays, loading, error }: TodayAnswerProps) {
  const [openTicker, setOpenTicker] = useState<string | null>(null)

  const topBuys = useMemo(() => filterTopBuyPlays(plays, 10), [plays])
  const forming = useMemo(
    () => plays.filter(isFormingBuy),
    [plays]
  )
  const mood = useMemo(() => computeMood(plays), [plays])
  const n = topBuys.length

  const toggleRow = useCallback((ticker: string) => {
    setOpenTicker((prev) => (prev === ticker ? null : ticker))
  }, [])

  if (loading) {
    return <AnswerSkeleton />
  }

  if (error) {
    return (
      <section className="mb-10">
        <div className="text-center py-12 border border-[#1E293B] bg-[#141B2D]/20 rounded-2xl">
          <AlertTriangle className="w-10 h-10 mx-auto text-[#FF4D6A] mb-3" />
          <h3 className="text-lg font-bold text-[#F1F5F9]">Failed to Sync Channels</h3>
          <p className="text-xs text-[#64748B] mt-2 max-w-xs mx-auto">
            Please check your database connectivity or API network route.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 px-4 py-2 text-xs font-bold rounded-lg bg-[#00D4AA]/10 hover:bg-[#00D4AA]/25 text-[#00D4AA] border border-[#00D4AA]/30 transition-all duration-200"
          >
            Re-initialize Link
          </button>
        </div>
      </section>
    )
  }

  const line1 =
    n === 1 ? (
      <>
        <span className={`${MONO} text-[#00D4AA]`}>1</span>
        <span className="text-[#A9B4C6]"> name the channels agree on.</span>
      </>
    ) : (
      <>
        <span className={`${MONO} text-[#00D4AA]`}>{n}</span>
        <span className="text-[#A9B4C6]"> names the channels agree on.</span>
      </>
    )

  const renderLine2 = () => {
    if (!mood.word) {
      return <p className="text-sm text-[#A9B4C6] mt-2">{mood.line2}</p>
    }
    return (
      <p className="text-sm text-[#A9B4C6] mt-2">
        The 30-day tape is <span style={{ color: mood.color }}>{mood.word}</span>, with{' '}
        <span className={`${MONO} text-[#00D4AA]`}>{mood.buyCount}</span> buys and{' '}
        <span className={`${MONO} text-[#FF4D6A]`}>{mood.sellCount}</span> sells.
      </p>
    )
  }

  return (
    <section className="mb-6">
      <h1 className="text-[2.5rem] md:text-[2.85rem] font-bold tracking-tight text-[#F1F5F9] leading-tight">
        Buy these now
      </h1>

      <p className="text-sm md:text-base mt-3">{line1}</p>
      {renderLine2()}

      {mood.showBar && (
        <div
          className="mt-4 h-[6px] w-full rounded-full overflow-hidden flex mb-[14px]"
          aria-hidden
        >
          <div className="h-full bg-[#00D4AA]" style={{ width: `${mood.buyShare}%` }} />
          <div className="h-full bg-[#FF4D6A]" style={{ width: `${mood.sellShare}%` }} />
        </div>
      )}

      {!mood.showBar && <div className="mb-[14px]" />}

      <div className="border-t border-[rgba(255,255,255,0.08)]">
        {topBuys.length === 0 ? (
          <p className="py-8 text-sm text-[#A9B4C6]">Nothing cleared the bar.</p>
        ) : (
          topBuys.map((play, idx) => (
            <BuyRow
              key={play.ticker}
              play={play}
              rank={idx + 1}
              expanded={openTicker === play.ticker}
              onToggle={() => toggleRow(play.ticker)}
            />
          ))
        )}
      </div>

      {forming.length > 0 && (
        <div className="mt-10 pt-8 border-t border-[#1E293B]">
          <h2 className="text-lg font-semibold text-[#F1F5F9] mb-3">Forming, not a buy yet</h2>
          <div className="flex flex-wrap gap-x-4 gap-y-2 mb-3">
            {forming.map((p) => (
              <Link
                key={p.ticker}
                href={`/ticker?s=${p.ticker}`}
                className={`${MONO} text-base text-[#8E9BB0] hover:text-[#A9B4C6] transition-colors`}
              >
                {p.ticker}
              </Link>
            ))}
          </div>
          <p className="text-sm text-[#A9B4C6]">Early coverage. None of these cleared the bar.</p>
        </div>
      )}
    </section>
  )
}

export function AllSignalsDisclosure({
  playsCount,
  open,
  onToggle,
  children,
}: {
  playsCount: number
  open: boolean
  onToggle: () => void
  children: React.ReactNode
}) {
  return (
    <div className="mt-10 border-t border-[#1E293B] pt-6">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full flex items-start justify-between gap-4 text-left py-3 outline-none focus-visible:ring-2 focus-visible:ring-[#00D4AA] rounded-lg"
      >
        <div>
          <span className="text-base font-semibold text-[#F1F5F9]">All signals</span>
          <p className="text-sm text-[#A9B4C6] mt-1">
            {playsCount} names. Buy and sell, grid, stream, terminal, and the four sorts.
          </p>
        </div>
        {open ? (
          <ChevronUp className="w-5 h-5 text-[#8E9BB0] shrink-0 mt-1" />
        ) : (
          <ChevronDown className="w-5 h-5 text-[#8E9BB0] shrink-0 mt-1" />
        )}
      </button>
      {open && <div className="mt-4">{children}</div>}
    </div>
  )
}