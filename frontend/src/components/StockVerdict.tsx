import type { StockVerdict as StockVerdictData } from '@/lib/stock-verdict'

const TONE_CLASS = {
  bull: 'text-[#00D4AA]',
  bear: 'text-[#FF4D6A]',
  flat: 'text-[#F1F5F9]',
} as const

const STRONG_CLASS = {
  'Strong Buy': 'sentiment-strong-buy',
  'Strong Sell': 'sentiment-strong-sell',
} as const

export default function StockVerdict({
  verdict,
  symbol,
}: {
  verdict: StockVerdictData | null
  symbol: string
}) {
  if (!verdict) {
    return (
      <section aria-label="Recommendation" className="mt-8">
        <h2 className="font-[family-name:var(--font-geist-mono)] text-4xl md:text-5xl font-bold tracking-tight text-[#F1F5F9] leading-none">
          No call yet
        </h2>
        <p className="mt-4 max-w-xl text-lg leading-snug text-[#8B95A8]">
          Tracked analysts have not published a view on {symbol}.
        </p>
        <a
          href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${symbol} stock analysis`)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 inline-flex text-sm font-semibold text-[#00D4AA] hover:text-[#00FFD0]"
        >
          Search YouTube
        </a>
      </section>
    )
  }

  const toneClass =
    verdict.label === 'Strong Buy' || verdict.label === 'Strong Sell'
      ? STRONG_CLASS[verdict.label]
      : TONE_CLASS[verdict.tone]

  return (
    <section aria-label="Recommendation" className="mt-8">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <h2 className={`font-[family-name:var(--font-geist-mono)] font-bold tracking-tight leading-[0.95] ${verdict.label.length > 12 ? 'text-4xl sm:text-5xl md:text-6xl' : 'text-5xl sm:text-6xl md:text-7xl'} ${toneClass}`}>
          {verdict.label}
        </h2>
        <p
          className="flex items-baseline gap-2 sm:pb-1"
          title="How tightly the analysts agree, scaled by how many separate voices weighed in."
        >
          <span className="font-[family-name:var(--font-geist-mono)] text-4xl sm:text-5xl font-bold tabular-nums text-[#F1F5F9]">
            {verdict.sure}%
          </span>
          <span className="text-base text-[#8B95A8]">sure</span>
        </p>
      </div>
      <p className="mt-5 max-w-xl text-lg leading-snug text-[#CBD5E1]">
        {verdict.summary}
      </p>
    </section>
  )
}
