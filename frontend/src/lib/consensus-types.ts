/**
 * Types and query builder for Channel Consensus (Spec §C.4, §D.6, §E.1).
 */

export type ConsensusMode = 'window' | 'per_channel'
export type ConsensusSort = 'videos' | 'agreement' | 'quality'
export type ConsensusStance = 'agree' | 'dissent' | 'neutral'
export type CallTier = 'strong_buy' | 'buy' | 'neutral' | 'sell' | 'strong_sell'

export interface ConsensusChannelStance {
  channel_id: string
  channel_name: string
  channel_thumbnail_url: string | null
  trust_weight: number
  sentiment: number
  conviction: number
  mention_count: number
  stance: ConsensusStance
}

export interface ConsensusBestVideo {
  youtube_video_id: string
  channel_name: string
  published_at: string
  title: string
}

export interface ConsensusStock {
  ticker: string
  stock_name: string
  direction: 'BUY' | 'SELL'
  channel_count: number
  mention_count: number
  agreeing_video_count?: number // videos whose call matches direction; optional only for pre-v4 cached payloads
  consensus_sentiment: number
  net_call_score?: number   // optional only for pre-v3 cached payloads; see D.3
  call_tier?: CallTier      // optional only for pre-v3 cached payloads; see D.3
  avg_conviction: number
  agreement_pct: number
  quality_score: number
  aura_score: number
  avg_target_price: number | null
  channels: ConsensusChannelStance[]
  dissent: ConsensusChannelStance[]
  best_source_video: ConsensusBestVideo | null
  why_bullets: string[]
}

export interface ConsensusChannelWithoutData {
  channel_id: string
  channel_name: string
}

export interface ConsensusMeta {
  mode: ConsensusMode
  days: number | null
  videos_per_channel: number | null
  min_channels: number
  sort: ConsensusSort
  channels_requested: number
  channels_with_data: number
  channels_without_data: ConsensusChannelWithoutData[]
  unknown_channel_ids: string[]
  videos_in_scope: number
  recommendations_in_scope: number
}

export interface ChannelConsensusResponse {
  generated_at: string
  meta: ConsensusMeta
  results: ConsensusStock[]
}

export interface ChannelPickerItem {
  channel_id: string
  channel_name: string
  trust_weight: number
  channel_thumbnail_url: string | null
  youtube_channel_id: string | null
  latest_video_date?: string | null
}

export type ChannelPickerSortOption = 'recent' | 'trust' | 'alpha'

export interface ConsensusQueryParams {
  channel_ids: string[]
  mode?: ConsensusMode
  days?: number
  videos_per_channel?: number
  min_channels?: number
  sort?: ConsensusSort
  limit?: number
}

/**
 * Pure helper to construct URLSearchParams for the consensus API.
 */
export function buildConsensusQuery(params: ConsensusQueryParams): string {
  const searchParams = new URLSearchParams()
  if (params.channel_ids.length > 0) {
    const sortedIds = [...params.channel_ids].sort()
    searchParams.set('channel_ids', sortedIds.join(','))
  }
  const mode = params.mode || 'window'
  searchParams.set('mode', mode)

  if (mode === 'window') {
    searchParams.set('days', String(params.days ?? 30))
  } else {
    searchParams.set('videos_per_channel', String(params.videos_per_channel ?? 5))
  }

  if (params.min_channels !== undefined) {
    searchParams.set('min_channels', String(params.min_channels))
  }
  if (params.sort) {
    searchParams.set('sort', params.sort)
  }
  if (params.limit !== undefined) {
    searchParams.set('limit', String(params.limit))
  }

  return searchParams.toString()
}
