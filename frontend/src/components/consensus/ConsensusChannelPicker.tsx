'use client'
/* eslint-disable @next/next/no-img-element */

import React, { useState, useMemo } from 'react'
import { Search, X, Users, Clock, Shield, ArrowDownAZ } from 'lucide-react'
import { ChannelPickerItem, ChannelPickerSortOption } from '@/lib/consensus-types'
import { formatRelativeTime } from '@/lib/utils'
import {
  Sheet,
  SheetContent,
  SheetTrigger,
  SheetClose,
} from '@/components/ui/sheet'

const AVATAR_COLORS = [
  '#00D4AA', // teal
  '#7C3AED', // purple
  '#F59E0B', // amber
  '#3B82F6', // blue
  '#EC4899', // pink
  '#10B981', // emerald
]

export function getAvatarColor(channelId: string): string {
  if (!channelId) return AVATAR_COLORS[0]
  const code = channelId.charCodeAt(0) + channelId.charCodeAt(channelId.length - 1)
  return AVATAR_COLORS[Math.abs(code) % AVATAR_COLORS.length]
}

function formatChannelRecency(dateStr?: string | null): string | null {
  if (!dateStr) return null
  try {
    const d = new Date(dateStr)
    if (isNaN(d.getTime())) return null
    return formatRelativeTime(dateStr)
  } catch {
    return null
  }
}

export function ChannelAvatar({
  channelId,
  channelName,
  thumbnailUrl,
  size = 28,
}: {
  channelId: string
  channelName: string
  thumbnailUrl?: string | null
  size?: number
}) {
  const [imgError, setImgError] = useState(false)
  const color = getAvatarColor(channelId)
  const initial = (channelName || '?').charAt(0).toUpperCase()

  if (thumbnailUrl && !imgError) {
    return (
      <img
        src={thumbnailUrl}
        alt={channelName}
        width={size}
        height={size}
        className="rounded-full object-cover ring-1 ring-white/10 shrink-0"
        style={{ width: size, height: size }}
        onError={() => setImgError(true)}
      />
    )
  }

  return (
    <div
      className="rounded-full flex items-center justify-center font-[family-name:var(--font-geist-mono)] font-bold ring-1 ring-white/10 shrink-0"
      style={{ width: size, height: size, backgroundColor: `${color}20`, color }}
      aria-hidden="true"
    >
      <span style={{ fontSize: size * 0.45 }}>{initial}</span>
    </div>
  )
}

interface ConsensusChannelPickerProps {
  channels: ChannelPickerItem[]
  selectedIds: string[]
  onToggle: (channelId: string) => void
  onSelectAll: () => void
  onSelectNone: () => void
  channelsWithoutData?: Set<string>
  loading?: boolean
}

export function ConsensusChannelPicker({
  channels,
  selectedIds,
  onToggle,
  onSelectAll,
  onSelectNone,
  channelsWithoutData = new Set(),
  loading = false,
}: ConsensusChannelPickerProps) {
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState<ChannelPickerSortOption>('recent')
  const [sheetOpen, setSheetOpen] = useState(false)

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])

  const filteredChannels = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = q
      ? channels.filter((c) => c.channel_name.toLowerCase().includes(q))
      : [...channels]

    return list.sort((a, b) => {
      if (sortBy === 'recent') {
        const dateA = a.latest_video_date ? new Date(a.latest_video_date).getTime() : 0
        const dateB = b.latest_video_date ? new Date(b.latest_video_date).getTime() : 0
        if (dateB !== dateA) return dateB - dateA
        if (b.trust_weight !== a.trust_weight) return b.trust_weight - a.trust_weight
        return a.channel_name.localeCompare(b.channel_name)
      }
      if (sortBy === 'trust') {
        if (b.trust_weight !== a.trust_weight) return b.trust_weight - a.trust_weight
        const dateA = a.latest_video_date ? new Date(a.latest_video_date).getTime() : 0
        const dateB = b.latest_video_date ? new Date(b.latest_video_date).getTime() : 0
        if (dateB !== dateA) return dateB - dateA
        return a.channel_name.localeCompare(b.channel_name)
      }
      // 'alpha'
      return a.channel_name.localeCompare(b.channel_name)
    })
  }, [channels, search, sortBy])

  const renderSortControls = () => (
    <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-[#0A0F1A] border border-[#1E293B] text-[11px] font-[family-name:var(--font-geist-mono)]">
      <button
        type="button"
        onClick={() => setSortBy('recent')}
        className={`flex items-center justify-center gap-1.5 py-1 px-2 rounded-lg transition-all min-h-[30px] ${
          sortBy === 'recent'
            ? 'bg-[#00D4AA]/15 text-[#00D4AA] font-bold border border-[#00D4AA]/40 shadow-sm'
            : 'text-[#8B95A8] hover:text-[#F1F5F9] border border-transparent'
        }`}
        title="Sort by latest video uploads"
      >
        <Clock className="w-3 h-3 shrink-0" />
        <span>Recent</span>
      </button>

      <button
        type="button"
        onClick={() => setSortBy('trust')}
        className={`flex items-center justify-center gap-1.5 py-1 px-2 rounded-lg transition-all min-h-[30px] ${
          sortBy === 'trust'
            ? 'bg-[#00D4AA]/15 text-[#00D4AA] font-bold border border-[#00D4AA]/40 shadow-sm'
            : 'text-[#8B95A8] hover:text-[#F1F5F9] border border-transparent'
        }`}
        title="Sort by highest trust weight"
      >
        <Shield className="w-3 h-3 shrink-0" />
        <span>Trust</span>
      </button>

      <button
        type="button"
        onClick={() => setSortBy('alpha')}
        className={`flex items-center justify-center gap-1.5 py-1 px-2 rounded-lg transition-all min-h-[30px] ${
          sortBy === 'alpha'
            ? 'bg-[#00D4AA]/15 text-[#00D4AA] font-bold border border-[#00D4AA]/40 shadow-sm'
            : 'text-[#8B95A8] hover:text-[#F1F5F9] border border-transparent'
        }`}
        title="Sort alphabetically (A to Z)"
      >
        <ArrowDownAZ className="w-3 h-3 shrink-0" />
        <span>A – Z</span>
      </button>
    </div>
  )

  const renderLoadingSkeletons = () => (
    <div className="flex flex-col gap-1.5 max-h-64 md:max-h-64 overflow-y-auto pr-1">
      {[1, 2, 3, 4, 5].map((i) => (
        <div
          key={i}
          className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl border border-[#1E293B]/60 bg-[#0A0F1A]/50 min-h-[44px] animate-pulse"
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-[26px] h-[26px] rounded-full bg-[#1E293B] shrink-0" />
            <div className="flex flex-col gap-1.5 min-w-0 flex-1">
              <div className="h-3 rounded bg-[#1E293B] w-28" />
              <div className="h-2 rounded bg-[#1E293B]/60 w-16" />
            </div>
          </div>
          <div className="w-4 h-4 rounded bg-[#1E293B]/80 shrink-0" />
        </div>
      ))}
    </div>
  )

  const renderChannelList = () => {
    if (loading || (channels.length === 0 && !search.trim())) {
      return renderLoadingSkeletons()
    }

    if (filteredChannels.length === 0) {
      return (
        <div className="py-6 text-center text-xs text-[#8B95A8] font-[family-name:var(--font-geist-mono)]">
          No channels match &ldquo;{search}&rdquo;
        </div>
      )
    }

    return (
      <div className="flex flex-col gap-1.5 max-h-64 md:max-h-64 overflow-y-auto pr-1">
        {filteredChannels.map((c) => {
          const isSelected = selectedSet.has(c.channel_id)
          const hasNoData = channelsWithoutData.has(c.channel_id)
          const recency = formatChannelRecency(c.latest_video_date)

          return (
            <label
              key={c.channel_id}
              className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl border text-xs cursor-pointer transition-all min-h-[44px] ${
                isSelected
                  ? 'bg-[#00D4AA]/15 border-[#00D4AA]/40 text-[#F1F5F9]'
                  : 'bg-[#0A0F1A]/80 border-[#1E293B] text-[#8B95A8] hover:text-[#F1F5F9] hover:border-[#1E293B]/80'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <ChannelAvatar
                  channelId={c.channel_id}
                  channelName={c.channel_name}
                  thumbnailUrl={c.channel_thumbnail_url}
                  size={26}
                />
                <div className="flex flex-col min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-bold text-[#F1F5F9] truncate text-xs">
                      {c.channel_name}
                    </span>
                    {hasNoData && (
                      <span className="shrink-0 text-[10px] font-mono text-[#F59E0B] px-1.5 py-0.2 rounded bg-[#F59E0B]/10 border border-[#F59E0B]/20">
                        no data in scope
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] font-[family-name:var(--font-geist-mono)] text-[#8B95A8]">
                    <span>{c.trust_weight ? Number(c.trust_weight).toFixed(1) : '1.0'}× Trust</span>
                    {recency && (
                      <>
                        <span className="text-[#334155]">•</span>
                        <span className="text-[#64748B]">{recency}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <input
                type="checkbox"
                checked={isSelected}
                onChange={() => onToggle(c.channel_id)}
                className="h-4 w-4 rounded border-[#1E293B] bg-[#0A0F1A] text-[#00D4AA] focus:ring-1 focus:ring-[#00D4AA] focus:outline-none cursor-pointer shrink-0 accent-[#00D4AA]"
                aria-label={`Select ${c.channel_name}`}
              />
            </label>
          )
        })}
      </div>
    )
  }

  return (
    <div className="w-full">
      {/* Desktop View: Left panel inside controls bar */}
      <div className="hidden md:flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-[#F1F5F9] uppercase tracking-wider font-[family-name:var(--font-geist-mono)]">
              Channels
            </span>
            <span
              className="text-xs font-mono px-2 py-0.5 rounded-full bg-[#1E293B] text-[#00D4AA] font-semibold"
              aria-live="polite"
            >
              {selectedIds.length} selected
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs font-[family-name:var(--font-geist-mono)]">
            <button
              type="button"
              onClick={onSelectAll}
              className="text-[#8B95A8] hover:text-[#00D4AA] transition-colors py-1 px-1.5"
            >
              All
            </button>
            <span className="text-[#1E293B]">|</span>
            <button
              type="button"
              onClick={onSelectNone}
              className="text-[#8B95A8] hover:text-[#FF4D6A] transition-colors py-1 px-1.5"
            >
              None
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#475569]" />
          <input
            type="text"
            placeholder="Search channels..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-8 py-1.5 rounded-xl bg-[#0A0F1A] border border-[#1E293B] text-xs text-[#F1F5F9] placeholder-[#475569] focus:outline-none focus:border-[#00D4AA]/50 font-[family-name:var(--font-geist-mono)]"
            aria-label="Filter channels by name"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#F1F5F9] p-0.5"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Sort Controls */}
        {renderSortControls()}

        {/* Channels List */}
        {renderChannelList()}
      </div>

      {/* Mobile View: Disclosure / Sheet Button */}
      <div className="md:hidden flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetTrigger className="flex-1 flex items-center justify-between px-4 py-2.5 rounded-xl bg-[#0A0F1A] border border-[#1E293B] text-xs font-semibold text-[#F1F5F9] hover:border-[#00D4AA]/40 transition-all min-h-[44px]">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#00D4AA]" />
                <span>Choose Channels</span>
              </div>
              <span className="font-mono px-2 py-0.5 rounded-full bg-[#1E293B] text-[#00D4AA] text-[11px]">
                {selectedIds.length}
              </span>
            </SheetTrigger>

            <SheetContent
              side="bottom"
              className="bg-[#141B2D] border-t border-[#1E293B] p-4 max-h-[85vh] flex flex-col rounded-t-2xl"
            >
              <div className="flex items-center justify-between pb-3 border-b border-[#1E293B]/60">
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-sm text-[#F1F5F9]">Select Channels</h3>
                  <span className="text-xs font-mono text-[#00D4AA] px-2 py-0.5 rounded-full bg-[#0A0F1A]">
                    {selectedIds.length} selected
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs font-mono">
                  <button
                    type="button"
                    onClick={onSelectAll}
                    className="text-[#8B95A8] hover:text-[#00D4AA] py-1 px-2"
                  >
                    All
                  </button>
                  <span className="text-[#1E293B]">|</span>
                  <button
                    type="button"
                    onClick={onSelectNone}
                    className="text-[#8B95A8] hover:text-[#FF4D6A] py-1 px-2"
                  >
                    None
                  </button>
                </div>
              </div>

              <div className="relative my-3">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#475569]" />
                <input
                  type="text"
                  placeholder="Search channels..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-8 py-2 rounded-xl bg-[#0A0F1A] border border-[#1E293B] text-xs text-[#F1F5F9] placeholder-[#475569] focus:outline-none focus:border-[#00D4AA]/50 font-mono"
                  aria-label="Filter channels by name"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#F1F5F9] p-0.5"
                    aria-label="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="mb-3">
                {renderSortControls()}
              </div>

              <div className="flex-1 overflow-y-auto">
                {renderChannelList()}
              </div>

              <div className="pt-3 border-t border-[#1E293B] mt-2">
                <SheetClose className="w-full py-2.5 rounded-xl bg-[#00D4AA] text-[#0A0F1A] font-bold text-xs uppercase tracking-wider hover:bg-[#00FFD0] transition-colors min-h-[44px]">
                  Done ({selectedIds.length} channel{selectedIds.length === 1 ? '' : 's'})
                </SheetClose>
              </div>
            </SheetContent>
          </Sheet>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onSelectAll}
              className="px-2.5 py-2 rounded-xl bg-[#0A0F1A] border border-[#1E293B] text-[11px] font-mono text-[#8B95A8] hover:text-[#00D4AA] min-h-[44px]"
            >
              All
            </button>
            <button
              type="button"
              onClick={onSelectNone}
              className="px-2.5 py-2 rounded-xl bg-[#0A0F1A] border border-[#1E293B] text-[11px] font-mono text-[#8B95A8] hover:text-[#FF4D6A] min-h-[44px]"
            >
              Clear
            </button>
          </div>
        </div>

        {/* Mobile removable selected channel chips */}
        {selectedIds.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {channels
              .filter((c) => selectedSet.has(c.channel_id))
              .map((c) => (
                <span
                  key={c.channel_id}
                  className="inline-flex items-center gap-1.5 pl-2 pr-1.5 py-1 rounded-lg bg-[#141B2D] border border-[#1E293B] text-[11px] text-[#F1F5F9]"
                >
                  <span className="truncate max-w-[120px] font-semibold">{c.channel_name}</span>
                  <button
                    type="button"
                    onClick={() => onToggle(c.channel_id)}
                    className="p-1 rounded hover:bg-white/10 text-[#8B95A8] hover:text-[#FF4D6A] min-w-[24px] min-h-[24px] flex items-center justify-center"
                    aria-label={`Remove ${c.channel_name}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
          </div>
        )}
      </div>
    </div>
  )
}
