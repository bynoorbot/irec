'use client'

import React, { Suspense, useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { useSearchParams } from 'next/navigation'
import { AlertCircle, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import {
  ChannelPickerItem,
  ChannelConsensusResponse,
  ConsensusMode,
  ConsensusSort,
  buildConsensusQuery,
} from '@/lib/consensus-types'
import { ConsensusChannelPicker } from '@/components/consensus/ConsensusChannelPicker'
import { ConsensusLeaderboard } from '@/components/consensus/ConsensusLeaderboard'
import { BetaBadge } from '@/components/BetaBadge'

function getConsensusBackendUrl(): string {
  const url = process.env.NEXT_PUBLIC_BACKEND_URL || process.env.NEXT_PUBLIC_API_URL
  if (url && !url.includes('localhost') && !url.includes('127.0.0.1')) {
    return url.replace(/\/$/, '')
  }
  if (typeof window !== 'undefined' && !window.location.hostname.includes('localhost') && !window.location.hostname.includes('127.0.0.1')) {
    return 'https://irec-backend-f5xyrqhyjq-uc.a.run.app'
  }
  return (url || 'http://localhost:8000').replace(/\/$/, '')
}

function ConsensusContent() {
  const searchParams = useSearchParams()

  // ─── State ───
  const [channels, setChannels] = useState<ChannelPickerItem[]>([])
  const [channelsLoading, setChannelsLoading] = useState<boolean>(true)

  // Selection & Controls (Initialized lazily from URL or sessionStorage; URL wins)
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return []
    const urlChannels = searchParams?.get('channels') || searchParams?.get('channel_ids')
    if (urlChannels) {
      return urlChannels.split(',').map((id) => id.trim()).filter(Boolean)
    }
    try {
      const saved = sessionStorage.getItem('consensus_channelIds')
      if (saved) return JSON.parse(saved)
    } catch {
      // Ignore
    }
    return []
  })

  const [mode, setMode] = useState<ConsensusMode>(() => {
    const urlMode = searchParams?.get('mode') as ConsensusMode | null
    if (urlMode === 'window' || urlMode === 'per_channel') return urlMode
    if (typeof window !== 'undefined') {
      try {
        const saved = sessionStorage.getItem('consensus_scope')
        if (saved) {
          const parsed = JSON.parse(saved)
          if (parsed.mode === 'window' || parsed.mode === 'per_channel') return parsed.mode
        }
      } catch {
        // Ignore
      }
    }
    return 'window'
  })

  const [days, setDays] = useState<number>(() => {
    const urlDays = searchParams?.get('days')
    if (urlDays && !isNaN(Number(urlDays))) return Number(urlDays)
    if (typeof window !== 'undefined') {
      try {
        const saved = sessionStorage.getItem('consensus_scope')
        if (saved) {
          const parsed = JSON.parse(saved)
          if (parsed.days) return Number(parsed.days)
        }
      } catch {
        // Ignore
      }
    }
    return 30
  })

  const [videosPerChannel, setVideosPerChannel] = useState<number>(() => {
    const urlVpc = searchParams?.get('videos_per_channel')
    if (urlVpc && !isNaN(Number(urlVpc))) return Number(urlVpc)
    if (typeof window !== 'undefined') {
      try {
        const saved = sessionStorage.getItem('consensus_scope')
        if (saved) {
          const parsed = JSON.parse(saved)
          if (parsed.videosPerChannel) return Number(parsed.videosPerChannel)
        }
      } catch {
        // Ignore
      }
    }
    return 5
  })

  const [sort, setSort] = useState<ConsensusSort>(() => {
    const urlSort = searchParams?.get('sort') as ConsensusSort | null
    if (urlSort === 'agreement' || urlSort === 'quality' || urlSort === 'videos') return urlSort
    return 'videos'
  })

  const [expandedTicker, setExpandedTicker] = useState<string | null>(null)

  // API Data & States
  const [data, setData] = useState<ChannelConsensusResponse | null>(null)
  const [loading, setLoading] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)

  // Debounce ref
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null)

  // ─── 1. Load Channels (Backend profiles with Supabase fallback) ───
  useEffect(() => {
    async function loadChannels() {
      setChannelsLoading(true)
      const backendUrl = getConsensusBackendUrl()

      // 1. First attempt: fetch from cached backend channels profiles (includes latest_video_date)
      try {
        const res = await fetch(`${backendUrl}/api/v1/channels/profiles`)
        if (res.ok) {
          const json = await res.json()
          if (json.profiles && Array.isArray(json.profiles) && json.profiles.length > 0) {
            setChannels(
              json.profiles.map((p: {
                channel_id: string
                channel_name: string
                trust_weight: number
                channel_thumbnail_url: string | null
                youtube_channel_id: string | null
                latest_video_date?: string | null
              }) => ({
                channel_id: p.channel_id,
                channel_name: p.channel_name,
                trust_weight: Number(p.trust_weight) || 1.0,
                channel_thumbnail_url: p.channel_thumbnail_url || null,
                youtube_channel_id: p.youtube_channel_id || null,
                latest_video_date: p.latest_video_date || null,
              }))
            )
            setChannelsLoading(false)
            return
          }
        }
      } catch {
        // Fallback to Supabase direct query
      }

      // 2. Fallback: Supabase direct query + latest videos for recency
      try {
        const supabase = createClient()
        const [channelsRes, videosRes] = await Promise.all([
          supabase
            .from('channels')
            .select('channel_id, channel_name, trust_weight, created_at, channel_thumbnail_url, youtube_channel_id')
            .order('channel_name', { ascending: true }),
          supabase
            .from('videos')
            .select('channel_id, published_at')
            .order('published_at', { ascending: false })
            .limit(300),
        ])

        if (!channelsRes.error && channelsRes.data) {
          const latestVideoMap = new Map<string, string>()
          if (videosRes.data) {
            for (const v of videosRes.data) {
              if (v.channel_id && v.published_at && !latestVideoMap.has(v.channel_id)) {
                latestVideoMap.set(v.channel_id, v.published_at)
              }
            }
          }

          setChannels(
            channelsRes.data.map((c) => ({
              channel_id: c.channel_id,
              channel_name: c.channel_name,
              trust_weight: Number(c.trust_weight) || 1.0,
              channel_thumbnail_url: c.channel_thumbnail_url || null,
              youtube_channel_id: c.youtube_channel_id || null,
              latest_video_date: latestVideoMap.get(c.channel_id) || null,
            }))
          )
        }
      } catch (e) {
        console.error('Failed to load channels for consensus picker:', e)
      } finally {
        setChannelsLoading(false)
      }
    }
    loadChannels()
  }, [])

  // ─── 2. Mirror Selection to URL and sessionStorage ───
  useEffect(() => {
    try {
      sessionStorage.setItem('consensus_channelIds', JSON.stringify(selectedIds))
      sessionStorage.setItem(
        'consensus_scope',
        JSON.stringify({ mode, days, videosPerChannel })
      )

      const p = new URLSearchParams()
      if (selectedIds.length > 0) p.set('channels', selectedIds.join(','))
      if (mode !== 'window') p.set('mode', mode)
      if (mode === 'window' && days !== 30) p.set('days', String(days))
      if (mode === 'per_channel' && videosPerChannel !== 5) {
        p.set('videos_per_channel', String(videosPerChannel))
      }
      if (sort !== 'videos') p.set('sort', sort)

      const newUrl = `${window.location.pathname}${p.toString() ? `?${p.toString()}` : ''}`
      window.history.replaceState(null, '', newUrl)
    } catch {
      // Ignore
    }
  }, [selectedIds, mode, days, videosPerChannel, sort])

  // ─── 3. Fetch Consensus (Latest-wins with ETag & localStorage cache) ───
  const fetchConsensus = useCallback(
    async (
      channelIdsToFetch: string[],
      modeToFetch: ConsensusMode,
      daysToFetch: number,
      vpcToFetch: number,
      sortToFetch: ConsensusSort,
      activeRef: { current: boolean }
    ) => {
      if (channelIdsToFetch.length < 1) {
        setData(null)
        setLoading(false)
        setError(null)
        return
      }

      setLoading(true)
      setError(null)

      const safeChannelIds = channelIdsToFetch.slice(0, 100)

      const queryStr = buildConsensusQuery({
        channel_ids: safeChannelIds,
        mode: modeToFetch,
        days: daysToFetch,
        videos_per_channel: vpcToFetch,
        min_channels: channelIdsToFetch.length >= 2 ? 2 : 1,
        sort: sortToFetch,
      })

      const cacheKey = `aura_channel_consensus_${queryStr}`
      let cachedPayload: ChannelConsensusResponse | null = null
      let cachedEtag: string | null = null

      try {
        const stored = localStorage.getItem(cacheKey)
        if (stored) {
          const parsed = JSON.parse(stored)
          if (parsed.payload) {
            cachedPayload = parsed.payload
            cachedEtag = parsed.etag || null
          }
        }
      } catch {
        // Ignore cache parse error
      }

      const backendUrl = getConsensusBackendUrl()
      const headers: Record<string, string> = {}
      if (cachedEtag) {
        headers['If-None-Match'] = cachedEtag
      }

      try {
        const res = await fetch(`${backendUrl}/api/v1/channel-consensus?${queryStr}`, {
          headers,
        })

        if (!activeRef.current) return

        if (res.status === 304 && cachedPayload) {
          setData(cachedPayload)
          setLoading(false)
          return
        }

        if (!res.ok) {
          let errorMsg = `Server returned HTTP ${res.status}`
          try {
            const errJson = await res.json()
            if (errJson?.detail) {
              errorMsg = typeof errJson.detail === 'string' ? errJson.detail : JSON.stringify(errJson.detail)
            }
          } catch {
            // Non-JSON response
          }
          throw new Error(errorMsg)
        }

        const json: ChannelConsensusResponse = await res.json()
        if (!activeRef.current) return

        setData(json)
        setLoading(false)

        // Store to localStorage cache
        const etagHeader = res.headers.get('ETag')
        try {
          localStorage.setItem(
            cacheKey,
            JSON.stringify({ payload: json, etag: etagHeader })
          )
        } catch {
          // Quota exceeded or private browsing
        }
      } catch (err: unknown) {
        if (!activeRef.current) return
        if (err instanceof DOMException && err.name === 'AbortError') return
        console.error('Channel consensus fetch failed:', err)
        setError(err instanceof Error ? err.message : 'Failed to load Tally')
        setLoading(false)
      }
    },
    []
  )

  useEffect(() => {
    const activeRef = { current: true }

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
    }

    debounceTimerRef.current = setTimeout(() => {
      fetchConsensus(selectedIds, mode, days, videosPerChannel, sort, activeRef)
    }, 300)

    return () => {
      activeRef.current = false
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
      }
    }
  }, [selectedIds, mode, days, videosPerChannel, sort, fetchConsensus])

  // ─── Interaction Handlers ───
  const handleToggleChannel = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  const handleSelectAll = () => {
    setSelectedIds(channels.slice(0, 50).map((c) => c.channel_id))
  }

  const handleSelectNone = () => {
    setSelectedIds([])
  }

  const handleToggleExpand = (ticker: string) => {
    setExpandedTicker((prev) => (prev === ticker ? null : ticker))
  }

  // ─── Derived States (Spec §B.4) ───
  const isIdle = selectedIds.length < 1

  const channelsWithoutDataSet = useMemo(() => {
    if (!data?.meta?.channels_without_data) return new Set<string>()
    return new Set(data.meta.channels_without_data.map((c) => c.channel_id))
  }, [data])

  const hasPartialData = (data?.meta?.channels_without_data?.length || 0) > 0

  const allStocksBelowAgreement = useMemo(() => {
    if (!data || data.results.length === 0) return true
    return data.results.every((s) => s.agreement_pct < 50)
  }, [data])

  const isNoAgreement =
    !isIdle && !loading && data !== null && (data.results.length === 0 || allStocksBelowAgreement)

  return (
    <div className="min-h-screen bg-[#0A0F1A] text-[#E2E8F0] px-4 py-8 md:px-8 md:py-12 pb-28">
      <div className="w-full min-w-0 max-w-6xl mx-auto flex flex-col gap-6">
        {/* ─── Compact Header (Spec §D.1 — target ≤ 7rem, no hero) ─── */}
        <header className="flex flex-col gap-1.5 animate-fade-up">
          <span className="text-[10px] font-black uppercase tracking-[0.25em] text-[#64748B] font-[family-name:var(--font-geist-mono)]">
            Many voices, one call
          </span>
          <h1 className="flex flex-wrap items-center gap-2.5 text-3xl md:text-4xl font-black font-[family-name:var(--font-geist-mono)] text-[#F1F5F9] tracking-tight">
            Tally
            <BetaBadge className="px-2 py-0.5 text-[10px]" />
          </h1>
          <p className="text-xs md:text-sm text-[#8B95A8] max-w-xl font-[family-name:var(--font-geist-sans)]">
            Pick your creators, then see which stocks they are calling together — ranked by how many videos line up on the same side.
          </p>
          <p className="text-[11px] leading-relaxed text-[#F59E0B]/90 font-[family-name:var(--font-geist-mono)]">
            Beta — ranking is still being tuned. Default order is most agreeing videos first; see “How this is ordered” above the results.
          </p>
        </header>

        {/* ─── Controls Bar (Spec §D.1, §D.2, §D.3) ─── */}
        <section className="rounded-2xl bg-[#141B2D]/60 border border-[#1E293B] p-4 animate-fade-up stagger-1">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            {/* Left Column: Channel Picker (col-span-6 on desktop) */}
            <div className="md:col-span-6 lg:col-span-5">
              <ConsensusChannelPicker
                channels={channels}
                selectedIds={selectedIds}
                onToggle={handleToggleChannel}
                onSelectAll={handleSelectAll}
                onSelectNone={handleSelectNone}
                channelsWithoutData={channelsWithoutDataSet}
                loading={channelsLoading}
              />
            </div>

            {/* Right Column: Scope & Sort Controls (col-span-6/7 on desktop) */}
            <div className="md:col-span-6 lg:col-span-7 flex flex-col gap-5 pt-1 md:border-l md:border-[#1E293B]/60 md:pl-6">
              {/* Scope Segmented Control */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#64748B] font-[family-name:var(--font-geist-mono)]">
                    Scope Mode
                  </span>
                  <span className="text-[11px] font-mono text-[#8B95A8]">
                    {mode === 'window' ? `${days}-day window` : `Latest ${videosPerChannel} ingested vids`}
                  </span>
                </div>

                <div className="flex items-center gap-1 rounded-xl bg-[#0A0F1A] p-1 border border-[#1E293B]">
                  <button
                    type="button"
                    onClick={() => setMode('window')}
                    aria-pressed={mode === 'window'}
                    className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold font-[family-name:var(--font-geist-mono)] transition-all min-h-[38px] ${
                      mode === 'window'
                        ? 'bg-[#00D4AA]/20 text-[#00D4AA] border border-[#00D4AA]/30'
                        : 'text-[#64748B] hover:text-[#F1F5F9]'
                    }`}
                  >
                    Window
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('per_channel')}
                    aria-pressed={mode === 'per_channel'}
                    className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold font-[family-name:var(--font-geist-mono)] transition-all min-h-[38px] ${
                      mode === 'per_channel'
                        ? 'bg-[#00D4AA]/20 text-[#00D4AA] border border-[#00D4AA]/30'
                        : 'text-[#64748B] hover:text-[#F1F5F9]'
                    }`}
                  >
                    Per channel
                  </button>
                </div>
              </div>

              {/* Mode Presets */}
              {mode === 'window' ? (
                <div className="flex flex-col gap-1.5">
                  <span className="text-[10px] uppercase font-bold text-[#64748B] font-[family-name:var(--font-geist-mono)]">
                    Trailing Window (Days)
                  </span>
                  <div className="flex items-center gap-2 flex-wrap">
                    {[7, 14, 30, 90].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDays(d)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold border transition-all min-h-[36px] ${
                          days === d
                            ? 'bg-[#00D4AA]/20 border-[#00D4AA]/50 text-[#00D4AA]'
                            : 'bg-[#0A0F1A] border-[#1E293B] text-[#8B95A8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        {d}d
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] uppercase font-bold text-[#64748B] font-[family-name:var(--font-geist-mono)]">
                      Videos per channel
                    </span>
                    <span className="text-[10px] font-mono text-[#F59E0B] px-1.5 py-0.2 rounded bg-[#F59E0B]/10 border border-[#F59E0B]/20">
                      ingested
                    </span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {[1, 3, 5, 10, 20].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setVideosPerChannel(n)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold border transition-all min-h-[36px] ${
                          videosPerChannel === n
                            ? 'bg-[#00D4AA]/20 border-[#00D4AA]/50 text-[#00D4AA]'
                            : 'bg-[#0A0F1A] border-[#1E293B] text-[#8B95A8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Sort Ranking Selector (Spec §C.5) */}
              <div className="flex flex-col gap-1.5 pt-1">
                <span className="text-[10px] uppercase font-bold text-[#64748B] font-[family-name:var(--font-geist-mono)]">
                  Ranking Objective
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setSort('videos')}
                    className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all min-h-[50px] ${
                      sort === 'videos'
                        ? 'bg-[#00D4AA]/15 border-[#00D4AA]/40 text-[#F1F5F9]'
                        : 'bg-[#0A0F1A] border-[#1E293B] text-[#8B95A8] hover:border-[#1E293B]/80'
                    }`}
                  >
                    <span className={`text-xs font-bold ${sort === 'videos' ? 'text-[#00D4AA]' : 'text-[#C8D1DE]'}`}>
                      Most agreeing videos
                    </span>
                    <span className="text-[10px] text-[#8B95A8]">
                      Most videos on the same side first
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSort('quality')}
                    className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all min-h-[50px] ${
                      sort === 'quality'
                        ? 'bg-[#00D4AA]/15 border-[#00D4AA]/40 text-[#F1F5F9]'
                        : 'bg-[#0A0F1A] border-[#1E293B] text-[#8B95A8] hover:border-[#1E293B]/80'
                    }`}
                  >
                    <span className={`text-xs font-bold ${sort === 'quality' ? 'text-[#00D4AA]' : 'text-[#C8D1DE]'}`}>
                      Better recommendation
                    </span>
                    <span className="text-[10px] text-[#8B95A8]">
                      Strongest average call first (tiers)
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSort('agreement')}
                    className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all min-h-[50px] ${
                      sort === 'agreement'
                        ? 'bg-[#00D4AA]/15 border-[#00D4AA]/40 text-[#F1F5F9]'
                        : 'bg-[#0A0F1A] border-[#1E293B] text-[#8B95A8] hover:border-[#1E293B]/80'
                    }`}
                  >
                    <span className={`text-xs font-bold ${sort === 'agreement' ? 'text-[#00D4AA]' : 'text-[#C8D1DE]'}`}>
                      Most agreed
                    </span>
                    <span className="text-[10px] text-[#8B95A8]">
                      Closest scores, then more channels
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ─── Coverage Strip (Partial Data State — Spec §B.4, §D.2) ─── */}
        {hasPartialData && data && (
          <div className="p-3.5 rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/20 text-xs text-[#F59E0B] flex items-center justify-between gap-3 animate-fade-up">
            <div className="flex items-center gap-2">
              <span className="font-bold">Coverage note:</span>
              <span>
                {data.meta.channels_without_data.map((c) => c.channel_name).join(', ')}{' '}
                — no ingested videos in this scope.
              </span>
            </div>
          </div>
        )}

        {/* ─── Header Scope Line (Spec §B.4) ─── */}
        {!isIdle && data && !loading && (
          <div
            className="flex items-center justify-between text-xs text-[#8B95A8] font-[family-name:var(--font-geist-mono)] px-1"
            aria-live="polite"
          >
            <span>
              {data.meta.channels_requested} channel{data.meta.channels_requested === 1 ? '' : 's'} ·{' '}
              {data.meta.mode === 'window'
                ? `last ${data.meta.days} days`
                : `latest ${data.meta.videos_per_channel} videos/channel`}{' '}
              · {data.meta.videos_in_scope} videos in scope ·{' '}
              {data.meta.channels_requested === 1
                ? 'agreement measured within this channel'
                : `stocks with ≥${data.meta.min_channels} channels`}
            </span>
            <span className="font-bold text-[#F1F5F9]">
              {data.results.length} result{data.results.length === 1 ? '' : 's'}
            </span>
          </div>
        )}

        {/* ─── State Machine Content View ─── */}

        {/* 1. Idle / Empty Selection State (no channels selected) */}
        {isIdle ? (
          <div className="p-12 rounded-3xl bg-[#141B2D]/40 border border-[#1E293B] text-center flex flex-col items-center gap-4 animate-fade-up">
            <div className="p-4 rounded-2xl bg-[#00D4AA]/10 text-[#00D4AA]">
              <SlidersHorizontal className="w-8 h-8" />
            </div>
            <div className="space-y-1 max-w-md">
              <h3 className="text-lg font-bold text-[#F1F5F9] font-[family-name:var(--font-geist-mono)]">
                Select at least one channel
              </h3>
              <p className="text-xs text-[#8B95A8]">
                Tally measures how far creators&apos; calls line up. Pick two or more channels for a cross-channel consensus, or a single channel to see how it agrees with itself across its own videos.
              </p>
            </div>
            {channelsLoading ? (
              <div className="h-10 w-52 rounded-xl bg-[#1E293B] animate-pulse" />
            ) : (
              <button
                type="button"
                onClick={handleSelectAll}
                className="px-4 py-2.5 rounded-xl bg-[#00D4AA]/15 border border-[#00D4AA]/40 text-xs font-bold text-[#00D4AA] hover:bg-[#00D4AA]/25 transition-all min-h-[44px]"
              >
                Select all tracked channels ({channels.length})
              </button>
            )}
          </div>
        ) : loading ? (
          /* 2. Loading State (Skeletons) */
          <div className="space-y-3 animate-fade-up">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-16 rounded-2xl bg-[#141B2D]/40 border border-[#1E293B] animate-pulse flex items-center justify-between px-6"
              >
                <div className="flex items-center gap-4">
                  <div className="w-8 h-4 rounded bg-[#1E293B]" />
                  <div className="w-20 h-5 rounded bg-[#1E293B]" />
                  <div className="w-16 h-4 rounded bg-[#1E293B]" />
                </div>
                <div className="flex items-center gap-4">
                  <div className="w-24 h-3 rounded bg-[#1E293B]" />
                  <div className="w-12 h-4 rounded bg-[#1E293B]" />
                </div>
              </div>
            ))}
          </div>
        ) : error && !data ? (
          /* 3. Error State (Off-grid Node) */
          <div className="p-12 rounded-3xl bg-[#141B2D]/40 border border-[#FF4D6A]/30 text-center flex flex-col items-center gap-4 animate-fade-up">
            <div className="p-3.5 rounded-2xl bg-[#FF4D6A]/10 text-[#FF4D6A]">
              <AlertCircle className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-[#F1F5F9] font-mono">Off-grid Node</h3>
              <p className="text-xs text-[#8B95A8] max-w-sm">
                {error || 'Unable to load Tally for the selected channels right now.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const activeRef = { current: true }
                fetchConsensus(selectedIds, mode, days, videosPerChannel, sort, activeRef)
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FF4D6A]/15 border border-[#FF4D6A]/30 text-xs font-bold text-[#FF4D6A] hover:bg-[#FF4D6A]/25 transition-all min-h-[44px]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Query</span>
            </button>
          </div>
        ) : isNoAgreement ? (
          /* 4. No Agreement State (Spec §B.4) */
          <div className="p-10 rounded-3xl bg-[#141B2D]/40 border border-[#1E293B] flex flex-col items-center gap-6 text-center animate-fade-up">
            <div className="space-y-2 max-w-md">
              <span className="text-[10px] uppercase font-bold tracking-wider text-[#64748B] font-mono">
                Zero Convergence
              </span>
              <h3 className="text-lg font-bold text-[#F1F5F9] font-mono">
                No Agreement in this Scope
              </h3>
              <p className="text-xs text-[#8B95A8]">
                Your selected channels do not agree on stocks within this timeframe. Try widening the window to 90 days or adding more analysts to capture shared plays.
              </p>
            </div>

            <div className="flex items-center gap-3 flex-wrap justify-center">
              {mode === 'window' && days < 90 && (
                <button
                  type="button"
                  onClick={() => setDays(90)}
                  className="px-4 py-2 rounded-xl bg-[#00D4AA]/15 border border-[#00D4AA]/40 text-xs font-bold text-[#00D4AA] hover:bg-[#00D4AA]/25 transition-all min-h-[44px]"
                >
                  Widen Window to 90 Days
                </button>
              )}
              {selectedIds.length < channels.length && (
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="px-4 py-2 rounded-xl bg-[#1E293B] text-xs font-bold text-[#F1F5F9] hover:bg-[#1E293B]/80 transition-all min-h-[44px]"
                >
                  Select All Channels
                </button>
              )}
            </div>

            {/* Muted Closest to Agreement list (if any stocks exist below 50% threshold) */}
            {data && data.results.length > 0 && (
              <div className="w-full text-left pt-6 border-t border-[#1E293B]/60 space-y-3">
                <span className="text-[10px] uppercase font-bold tracking-wider text-[#64748B] font-mono block">
                  Closest to Agreement (Below 50% threshold)
                </span>
                <div className="w-full min-w-0 max-w-full space-y-2 opacity-75">
                  <ConsensusLeaderboard
                    results={data.results}
                    sort={sort}
                    selectedCount={selectedIds.length}
                    expandedTicker={expandedTicker}
                    onToggleExpand={handleToggleExpand}
                  />
                </div>
              </div>
            )}
          </div>
        ) : data ? (
          /* 5. Results State */
          <div className="w-full min-w-0 max-w-full space-y-4 animate-fade-up stagger-2">
            <ConsensusLeaderboard
              results={data.results}
              sort={sort}
              selectedCount={selectedIds.length}
              expandedTicker={expandedTicker}
              onToggleExpand={handleToggleExpand}
            />
          </div>
        ) : null}
      </div>
    </div>
  )
}

export default function ConsensusPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0A0F1A] text-[#E2E8F0] px-4 py-8 md:px-8 md:py-12 flex items-center justify-center">
          <div className="text-xs font-mono text-[#8B95A8] animate-pulse">
            Loading Tally...
          </div>
        </div>
      }
    >
      <ConsensusContent />
    </Suspense>
  )
}
