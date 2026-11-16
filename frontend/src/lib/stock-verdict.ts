export type VerdictLabel = 'Strong Buy' | 'Buy' | 'Neutral' | 'Sell' | 'Strong Sell' | 'No clear call'
export type VerdictTone = 'bull' | 'bear' | 'flat'

export interface VerdictCall {
  sentiment: number
  trustWeight?: number | null
  sentimentConfidence?: number | null
  convictionConfidence?: number | null
  channelId?: string | null
  targetPrice?: number | null
}

export interface StockVerdict {
  label: VerdictLabel
  tone: VerdictTone
  /** 5–99. Agreement, scaled down when few analysts have weighed in. */
  sure: number
  summary: string
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

/** Model confidences are stored as 0–1. Accept a 0–100 slip without crushing the result. */
function asUnit(value: number): number | null {
  if (!Number.isFinite(value)) return null
  return clamp01(value > 1 ? value / 100 : value)
}

function bucket(sentiment: number): VerdictTone {
  if (sentiment >= 0.5) return 'bull'
  if (sentiment <= -0.5) return 'bear'
  return 'flat'
}

function labelFromSentiment(value: number): VerdictLabel {
  if (value >= 1.5) return 'Strong Buy'
  if (value >= 0.5) return 'Buy'
  if (value <= -1.5) return 'Strong Sell'
  if (value <= -0.5) return 'Sell'
  return 'Neutral'
}

function toneFromLabel(label: VerdictLabel): VerdictTone {
  if (label === 'Neutral' || label === 'No clear call') return 'flat'
  if (label === 'Sell' || label === 'Strong Sell') return 'bear'
  return 'bull'
}

function priceDigits(prices: number[]): number {
  if (prices.some((price) => price < 1)) return 4
  if (prices.some((price) => price < 100)) return 2
  return 0
}

function writeSummary(input: {
  voices: number
  calls: number
  bull: number
  bear: number
  flat: number
  prices: number[]
}): string {
  const { voices, calls, bull, bear, flat, prices } = input
  const who = voices === 1 ? '1 analyst' : `${voices} analysts`
  const verb = voices === 1 ? 'says' : 'say'

  let stance: string
  if (bull === calls) stance = `${who} ${verb} buy.`
  else if (bear === calls) stance = `${who} ${verb} sell.`
  else if (flat === calls) stance = voices === 1 ? '1 analyst is neutral.' : `${who} are neutral.`
  else {
    const parts: string[] = []
    if (bull) parts.push(`${bull} buy`)
    if (bear) parts.push(`${bear} sell`)
    if (flat) parts.push(`${flat} neutral`)
    const across = calls !== voices ? `, ${calls} calls` : ''
    stance = `${who}${across}: ${parts.join(', ')}.`
  }

  if (prices.length === 0) return stance

  const digits = priceDigits(prices)
  const money = (price: number) => `$${price.toFixed(digits)}`
  const avg = prices.reduce((sum, price) => sum + price, 0) / prices.length
  const low = Math.min(...prices)
  const high = Math.max(...prices)
  if (prices.length === 1 || low === high) return `${stance} Target ${money(avg)}.`
  return `${stance} Target ${money(avg)}, from ${money(low)} to ${money(high)}.`
}

/**
 * One call and one certainty number.
 * The label is the trust-weighted average sentiment.
 * "Sure" is how much of the evidence sits on the same side as the call,
 * scaled by how many separate analysts spoke and by parse confidence when we have it.
 * One channel repeated three times still counts as one voice.
 */
export function buildStockVerdict(calls: VerdictCall[]): StockVerdict | null {
  if (calls.length === 0) return null

  const weights = calls.map((call) => Math.max(0.25, call.trustWeight ?? 1))
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0)
  const mean = calls.reduce((sum, call, index) => sum + call.sentiment * weights[index], 0) / weightSum
  let label = labelFromSentiment(mean)
  let tone = toneFromLabel(label)

  const agreeWeight = calls.reduce((sum, call, index) => (
    bucket(call.sentiment) === tone ? sum + weights[index] : sum
  ), 0)
  const agreement = agreeWeight / weightSum

  const channelIds = new Set(calls.map((call) => call.channelId).filter((id): id is string => Boolean(id)))
  const voices = channelIds.size || calls.length
  const coverage = voices >= 3 ? 1 : voices === 2 ? 0.8 : 0.6

  const modelScores = calls.flatMap((call) => {
    const raw = call.sentimentConfidence ?? call.convictionConfidence
    if (raw == null) return []
    const unit = asUnit(raw)
    return unit == null ? [] : [unit]
  })
  const model = modelScores.length
    ? modelScores.reduce((sum, score) => sum + score, 0) / modelScores.length
    : 1

  const sure = Math.round(Math.min(0.99, Math.max(0.05, agreement * coverage * model)) * 100)

  let bull = 0
  let bear = 0
  let flat = 0
  const prices: number[] = []
  for (const call of calls) {
    if (call.sentiment >= 0.5) bull += 1
    else if (call.sentiment <= -0.5) bear += 1
    else flat += 1
    if (call.targetPrice != null && call.targetPrice > 0) prices.push(call.targetPrice)
  }

  if (bull > 0 && bear > 0 && agreement < 0.5) {
    label = 'No clear call'
    tone = 'flat'
  }

  return {
    label,
    tone,
    sure,
    summary: writeSummary({ voices, calls: calls.length, bull, bear, flat, prices }),
  }
}
