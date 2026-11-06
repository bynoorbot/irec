"""Channel Consensus API router for Aura.

Computes cross-channel consensus and agreement over selected YouTube finance channels
using recommendations already stored in Supabase.
"""

import hashlib
import logging
import math
import statistics
import uuid
from datetime import datetime, timezone, timedelta
from typing import Optional, List, Dict, Any, Sequence, Literal

from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel

from app.database import _get_client, get_cache, set_cache, get_latest_extraction_time
from app.today_routes import (
    _rec_sentiment_continuous,
    _rec_conviction_0_100,
    parse_iso_datetime,
)

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/v1",
    tags=["channel-consensus"],
)


# --- Response Schemas (Spec §C.4) ---

class ConsensusChannelStance(BaseModel):
    channel_id: str
    channel_name: str
    channel_thumbnail_url: Optional[str] = None
    trust_weight: float
    sentiment: float
    conviction: float
    mention_count: int
    stance: str  # "agree" | "dissent" | "neutral"


class ConsensusBestVideo(BaseModel):
    youtube_video_id: str
    channel_name: str
    published_at: str
    title: str


CallTier = Literal["strong_buy", "buy", "neutral", "sell", "strong_sell"]


class ConsensusStock(BaseModel):
    ticker: str
    stock_name: str
    direction: str  # "BUY" | "SELL"
    channel_count: int
    mention_count: int
    agreeing_video_count: int = 0
    consensus_sentiment: float
    net_call_score: float
    call_tier: CallTier  # "strong_buy" | "buy" | "neutral" | "sell" | "strong_sell"
    avg_conviction: float
    agreement_pct: int
    quality_score: int
    aura_score: int
    avg_target_price: Optional[float] = None
    channels: List[ConsensusChannelStance]
    dissent: List[ConsensusChannelStance]
    best_source_video: Optional[ConsensusBestVideo] = None
    why_bullets: List[str]


class ConsensusChannelWithoutData(BaseModel):
    channel_id: str
    channel_name: str


class ConsensusMeta(BaseModel):
    mode: str
    days: Optional[int] = None
    videos_per_channel: Optional[int] = None
    min_channels: int
    sort: str
    channels_requested: int
    channels_with_data: int
    channels_without_data: List[ConsensusChannelWithoutData]
    unknown_channel_ids: List[str]
    videos_in_scope: int
    recommendations_in_scope: int


class ChannelConsensusResponse(BaseModel):
    generated_at: str
    meta: ConsensusMeta
    results: List[ConsensusStock]


# --- Helpers ---

def _canonical_cache_key(
    channel_ids: Sequence[str] | str,
    mode: str,
    days: Optional[int],
    videos_per_channel: Optional[int],
    min_channels: int,
    sort: str,
    limit: int,
) -> str:
    """Generate order-independent, canonical cache key (Spec §C.7)."""
    if isinstance(channel_ids, str):
        cids = [c.strip() for c in channel_ids.split(",") if c.strip()]
    else:
        cids = [str(c).strip() for c in channel_ids if str(c).strip()]

    sorted_ids = sorted(cids)
    md5_hash = hashlib.md5(",".join(sorted_ids).encode("utf-8")).hexdigest()[:12]
    scope_val = days if mode == "window" else videos_per_channel
    return f"aura_channel_consensus_v4_{md5_hash}_{mode}_{scope_val}_{min_channels}_{sort}_{limit}"


_CALL_TIER_RANK: Dict[CallTier, int] = {
    "strong_buy": 0, "buy": 1, "neutral": 2, "sell": 3, "strong_sell": 4,
}

def _tier_for_score(net_call_score: float) -> CallTier:
    """Five bands, same cutoffs as the sentiment badge (TickerRow)."""
    if net_call_score >= 1.5: return "strong_buy"
    if net_call_score >= 0.5: return "buy"
    if net_call_score > -0.5: return "neutral"
    if net_call_score > -1.5: return "sell"
    return "strong_sell"

def _call_tier_rank(tier: CallTier) -> int:
    return _CALL_TIER_RANK[tier]


def _net_call_score(channel_calls: Sequence[tuple[float, float]]) -> float:
    """Trust-weighted mean of per-channel calls (s_c, w_c). Equal opposing calls cancel."""
    total_weight = sum(w for _, w in channel_calls)
    if total_weight > 0:
        raw = sum(s * w for s, w in channel_calls) / total_weight
    elif channel_calls:
        raw = sum(s for s, _ in channel_calls) / len(channel_calls)
    else:
        raw = 0.0
    return round(max(-2.0, min(2.0, raw)), 2)


def consensus_rank_key(stock: ConsensusStock, sort: str):
    """Tier-first for quality/agreement. Videos sort ignores tiers: most agreeing videos first."""
    if sort == "videos":
        return (
            -stock.agreeing_video_count,
            -stock.channel_count,
            -abs(stock.net_call_score),
            -stock.avg_conviction,
            stock.ticker,
        )
    tier = _call_tier_rank(stock.call_tier)
    if sort == "quality":
        return (tier, -stock.quality_score, -stock.avg_conviction, -stock.agreement_pct, stock.ticker)
    return (
        tier,
        -stock.agreement_pct,
        -stock.channel_count,
        -abs(stock.net_call_score),
        -stock.avg_conviction,
        stock.ticker,
    )


def compute_consensus_for_ticker(
    ticker: str,
    recs: List[Dict[str, Any]],
    channel_map: Dict[str, Dict[str, Any]],
    now: datetime,
    min_channels: int,
) -> Optional[ConsensusStock]:
    """Pure per-ticker calculation (Spec §C.5).
    
    Returns ConsensusStock if ticker meets min_channels, otherwise None.
    """
    clean_ticker = (ticker or "").strip().upper()
    if not clean_ticker or not recs:
        return None

    # Group recs by distinct selected channel
    # Each rec may specify channel_id directly or via video_id lookup in channel_map
    recs_by_channel: Dict[str, List[Dict[str, Any]]] = {}
    total_weight = 0.0
    weighted_sentiment_sum = 0.0
    sentiments: List[float] = []
    convictions: List[float] = []
    target_prices: List[float] = []
    pub_dates: List[datetime] = []
    seven_days_ago = now - timedelta(days=7)
    recent_sentiments: List[float] = []
    older_sentiments: List[float] = []

    stock_name = clean_ticker

    for rec in recs:
        if not stock_name or stock_name == clean_ticker:
            candidate_name = rec.get("stock_name")
            if candidate_name:
                stock_name = candidate_name

        # Resolve channel metadata
        cid = rec.get("channel_id")
        vid = rec.get("video_id")
        c_info = {}
        if cid and cid in channel_map:
            c_info = channel_map[cid]
        elif vid and vid in channel_map:
            c_info = channel_map[vid]
            if not cid:
                cid = c_info.get("channel_id")

        channel_id = cid or c_info.get("channel_id") or rec.get("channel_id") or "unknown_channel"
        
        trust_weight_val = c_info.get("trust_weight")
        if trust_weight_val is None:
            trust_weight_val = rec.get("trust_weight")
        if trust_weight_val is None:
            trust_weight = 1.0
        else:
            try:
                trust_weight = float(trust_weight_val)
            except (ValueError, TypeError):
                trust_weight = 1.0

        if channel_id not in recs_by_channel:
            recs_by_channel[channel_id] = []
        recs_by_channel[channel_id].append(rec)

        sentiment = _rec_sentiment_continuous(rec)
        conviction = _rec_conviction_0_100(rec)

        sentiments.append(sentiment)
        convictions.append(conviction)
        total_weight += trust_weight
        weighted_sentiment_sum += sentiment * trust_weight

        t_price = rec.get("target_price")
        if t_price is not None:
            try:
                target_prices.append(float(t_price))
            except (ValueError, TypeError):
                pass

        pub_str = rec.get("published_at") or c_info.get("published_at") or (rec.get("videos") or {}).get("published_at")
        if pub_str:
            pub_dt = parse_iso_datetime(pub_str)
            if pub_dt.tzinfo is None:
                pub_dt = pub_dt.replace(tzinfo=timezone.utc)
            pub_dates.append(pub_dt)
            if pub_dt >= seven_days_ago:
                recent_sentiments.append(sentiment)
            else:
                older_sentiments.append(sentiment)

    channel_count = len(recs_by_channel)
    if channel_count < min_channels:
        return None

    mention_count = len(recs)

    # 1. Consensus sentiment (trust-weighted mean, -2..2)
    if total_weight > 0:
        raw_consensus_sentiment = weighted_sentiment_sum / total_weight
    else:
        raw_consensus_sentiment = sum(sentiments) / len(sentiments)
    consensus_sentiment = round(raw_consensus_sentiment, 2)

    # 2. Net call score & call tier (one call per channel)
    channel_calls: list[tuple[float, float]] = []
    for cid, ch_recs in recs_by_channel.items():
        c_info = channel_map.get(cid, {})
        tw_val = c_info.get("trust_weight")
        if tw_val is None:
            tw_val = ch_recs[0].get("trust_weight")
        try:
            ch_trust = float(tw_val) if tw_val is not None else 1.0
        except (ValueError, TypeError):
            ch_trust = 1.0
        mean_sent = sum(_rec_sentiment_continuous(r) for r in ch_recs) / len(ch_recs)
        channel_calls.append((mean_sent, ch_trust))
    net_call_score = _net_call_score(channel_calls)
    call_tier = _tier_for_score(net_call_score)

    # 3. Direction
    direction = "BUY" if net_call_score >= 0 else "SELL"
    direction_sign = 1 if net_call_score >= 0 else -1

    # Agreeing videos: individual calls in the stock's direction (buy/strong-buy for BUY, sell/strong-sell for SELL).
    if direction == "BUY":
        agreeing_video_count = sum(1 for s in sentiments if s >= 0.5)
    else:
        agreeing_video_count = sum(1 for s in sentiments if s <= -0.5)

    # 3. Avg conviction (0-100, 1dp)
    avg_conviction = round(sum(convictions) / len(convictions), 1)

    # 4. Agreement pct (0-100 int)
    if len(sentiments) > 1:
        stddev = statistics.pstdev(sentiments)
    else:
        stddev = 0.0
    agreement_pct = int(max(0.0, min(1.0, 1.0 - (stddev / 2.0))) * 100)

    # 5. Recency score (0-100)
    if pub_dates:
        latest_pub_date = max(pub_dates)
    else:
        latest_pub_date = now - timedelta(days=30)
    days_since_latest = max(0.0, (now - latest_pub_date).total_seconds() / 86400.0)
    recency_score = math.exp(-days_since_latest / 7.0) * 100.0

    # 6. Momentum score
    if recent_sentiments and older_sentiments:
        avg_recent = sum(recent_sentiments) / len(recent_sentiments)
        avg_older = sum(older_sentiments) / len(older_sentiments)
        delta = (avg_recent - avg_older) * direction_sign
        momentum_score = 50.0 + (delta / 4.0) * 50.0
    elif recent_sentiments:
        momentum_score = 75.0
    else:
        momentum_score = 25.0

    # 7. Sentiment score (0-100)
    abs_sentiment = abs(consensus_sentiment)
    if abs_sentiment <= 1.0:
        sentiment_score = 50.0 + (abs_sentiment * 25.0)
    else:
        sentiment_score = 75.0 + ((abs_sentiment - 1.0) * 25.0)
    sentiment_score = min(100.0, max(0.0, sentiment_score))

    # 8. Quality score (0-100 int) with pinned calculate_today_plays multipliers
    action_score_raw = (
        0.25 * sentiment_score +
        0.20 * avg_conviction +
        0.20 * agreement_pct +
        0.20 * recency_score +
        0.15 * momentum_score
    )

    if direction == "SELL":
        analyst_multiplier = min(1.0, 0.8 + 0.1 * channel_count)
    else:
        if channel_count >= 4:
            analyst_multiplier = 1.0
        elif channel_count == 3:
            analyst_multiplier = 0.85
        elif channel_count == 2:
            analyst_multiplier = 0.72
        else:
            analyst_multiplier = 0.60

    quality_score = int(max(0.0, min(100.0, action_score_raw * analyst_multiplier)))
    aura_score = quality_score

    # 9. Channel stances & Dissent
    d = 1 if direction == "BUY" else -1
    channels_stances: List[ConsensusChannelStance] = []

    for cid, ch_recs in recs_by_channel.items():
        # Get channel metadata
        c_info = channel_map.get(cid, {})
        first_rec = ch_recs[0]
        channel_name = c_info.get("channel_name") or first_rec.get("channel_name") or "Unknown Analyst"
        
        tw_val = c_info.get("trust_weight")
        if tw_val is None:
            tw_val = first_rec.get("trust_weight")
        try:
            ch_trust = float(tw_val) if tw_val is not None else 1.0
        except (ValueError, TypeError):
            ch_trust = 1.0

        thumb = c_info.get("channel_thumbnail_url") or first_rec.get("channel_thumbnail_url")

        ch_sentiments = [_rec_sentiment_continuous(r) for r in ch_recs]
        ch_convictions = [_rec_conviction_0_100(r) for r in ch_recs]
        mean_sent = sum(ch_sentiments) / len(ch_sentiments)
        mean_conv = sum(ch_convictions) / len(ch_convictions)

        product = mean_sent * d
        if product > 0:
            stance = "agree"
        elif product < 0:
            stance = "dissent"
        else:
            stance = "neutral"

        channels_stances.append(ConsensusChannelStance(
            channel_id=cid,
            channel_name=channel_name,
            channel_thumbnail_url=thumb,
            trust_weight=ch_trust,
            sentiment=round(mean_sent, 2),
            conviction=round(mean_conv, 1),
            mention_count=len(ch_recs),
            stance=stance,
        ))

    agreeing_channels = [c for c in channels_stances if c.stance == "agree"]
    # Agreeing channels ordered by absolute sentiment desc, then conviction desc, then channel_name
    agreeing_channels.sort(key=lambda c: (-abs(c.sentiment), -c.conviction, c.channel_name))

    # Dissent list = non-agreeing channels ordered by |sentiment| desc
    dissent_channels = [c for c in channels_stances if c.stance != "agree"]
    dissent_channels.sort(key=lambda c: (-abs(c.sentiment), -c.conviction, c.channel_name))

    # All channels with agreeing channels first
    sorted_channels = agreeing_channels + dissent_channels

    # 10. Best source video
    # Agreeing channel's rec with highest conviction; tie broke by latest published_at, then youtube_video_id asc
    agreeing_cids = {c.channel_id for c in agreeing_channels}
    agreeing_recs = [r for r in recs if (r.get("channel_id") or channel_map.get(r.get("video_id"), {}).get("channel_id")) in agreeing_cids]
    candidate_recs = agreeing_recs if agreeing_recs else recs

    def _rec_sort_key(r: Dict[str, Any]):
        conv = _rec_conviction_0_100(r)
        pub_str = r.get("published_at") or channel_map.get(r.get("video_id"), {}).get("published_at") or (r.get("videos") or {}).get("published_at", "")
        pub_ts = parse_iso_datetime(pub_str).timestamp() if pub_str else 0.0
        yt_id = r.get("youtube_video_id") or channel_map.get(r.get("video_id"), {}).get("youtube_video_id") or (r.get("videos") or {}).get("youtube_video_id", "")
        return (-conv, -pub_ts, yt_id)

    best_rec = sorted(candidate_recs, key=_rec_sort_key)[0] if candidate_recs else None
    best_source_video = None
    if best_rec:
        b_vid = best_rec.get("video_id")
        b_cinfo = channel_map.get(b_vid, {})
        yt_id = best_rec.get("youtube_video_id") or b_cinfo.get("youtube_video_id") or (best_rec.get("videos") or {}).get("youtube_video_id", "")
        b_cname = b_cinfo.get("channel_name") or best_rec.get("channel_name") or "Unknown Analyst"
        b_pub = best_rec.get("published_at") or b_cinfo.get("published_at") or (best_rec.get("videos") or {}).get("published_at", "")
        b_title = best_rec.get("title") or b_cinfo.get("title") or (best_rec.get("videos") or {}).get("title", "")
        best_source_video = ConsensusBestVideo(
            youtube_video_id=yt_id,
            channel_name=b_cname,
            published_at=b_pub,
            title=b_title,
        )

    # 11. Target price mean
    avg_target_price = round(sum(target_prices) / len(target_prices), 2) if target_prices else None

    # Why bullets (Spec §C.6)
    why_bullets = []
    # Bullet 1: Mentions in scope
    why_bullets.append(f"{mention_count} mention{'s' if mention_count > 1 else ''} in this selection")

    # Bullet 2: Agreement statement
    if agreement_pct >= 85 and channel_count >= 2:
        why_bullets.append(f"{channel_count} channels agree — consensus is {direction.lower()}ish")
    elif agreement_pct < 60:
        why_bullets.append(f"Mixed consensus ({agreement_pct}% agreement across {channel_count} channel{'s' if channel_count > 1 else ''})")
    else:
        why_bullets.append(f"{channel_count} independent channel{'s' if channel_count > 1 else ''} in scope")

    # Bullet 3: Conviction band
    if avg_conviction >= 80.0:
        why_bullets.append(f"Very high average conviction ({avg_conviction:.0f}/100)")
    elif avg_conviction >= 65.0:
        why_bullets.append(f"Strong conviction ({avg_conviction:.0f}/100)")
    else:
        why_bullets.append(f"Moderate conviction ({avg_conviction:.0f}/100)")

    return ConsensusStock(
        ticker=clean_ticker,
        stock_name=stock_name,
        direction=direction,
        channel_count=channel_count,
        mention_count=mention_count,
        agreeing_video_count=agreeing_video_count,
        consensus_sentiment=consensus_sentiment,
        net_call_score=net_call_score,
        call_tier=call_tier,
        avg_conviction=avg_conviction,
        agreement_pct=agreement_pct,
        quality_score=quality_score,
        aura_score=aura_score,
        avg_target_price=avg_target_price,
        channels=sorted_channels,
        dissent=dissent_channels,
        best_source_video=best_source_video,
        why_bullets=why_bullets,
    )


async def calculate_channel_consensus(
    channel_ids: List[str],
    mode: str = "window",
    days: int = 30,
    videos_per_channel: int = 5,
    min_channels: int = 2,
    sort: str = "videos",
    limit: int = 20,
    now: Optional[datetime] = None,
    client: Optional[Any] = None,
) -> ChannelConsensusResponse:
    """Core calculation logic with two-query plan (Spec §C.6)."""
    if now is None:
        now = datetime.now(timezone.utc)
    elif now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)

    if client is None:
        client = _get_client()

    # Query 0: Validate requested channels against channels table
    ch_res = client.table("channels").select(
        "channel_id, channel_name, trust_weight, channel_thumbnail_url"
    ).in_("channel_id", channel_ids).execute()

    known_channels_map: Dict[str, Dict[str, Any]] = {
        c["channel_id"]: c for c in (ch_res.data or [])
    }
    unknown_channel_ids = [cid for cid in channel_ids if cid not in known_channels_map]
    valid_channel_ids = [cid for cid in channel_ids if cid in known_channels_map]

    if not valid_channel_ids:
        return ChannelConsensusResponse(
            generated_at=now.isoformat(),
            meta=ConsensusMeta(
                mode=mode,
                days=days if mode == "window" else None,
                videos_per_channel=videos_per_channel if mode == "per_channel" else None,
                min_channels=min_channels,
                sort=sort,
                channels_requested=len(channel_ids),
                channels_with_data=0,
                channels_without_data=[],
                unknown_channel_ids=unknown_channel_ids,
                videos_in_scope=0,
                recommendations_in_scope=0,
            ),
            results=[],
        )

    # Q1: In-scope videos
    all_videos: List[Dict[str, Any]] = []
    page_size = 1000
    for i in range(20):
        res = (
            client.table("videos")
            .select("video_id, channel_id, youtube_video_id, published_at, title")
            .in_("channel_id", valid_channel_ids)
            .order("published_at", desc=True)
            .range(i * page_size, (i + 1) * page_size - 1)
            .execute()
        )
        data = res.data or []
        all_videos.extend(data)
        if len(data) < page_size:
            break

    in_scope_videos: List[Dict[str, Any]] = []

    if mode == "per_channel":
        # Group by channel_id, keep first videos_per_channel ordered by published_at desc, video_id desc
        by_channel: Dict[str, List[Dict[str, Any]]] = {cid: [] for cid in valid_channel_ids}
        for v in all_videos:
            cid = v.get("channel_id")
            if cid in by_channel:
                by_channel[cid].append(v)

        for cid, v_list in by_channel.items():
            def _vid_key(v: Dict[str, Any]):
                pub_str = v.get("published_at", "")
                pub_ts = parse_iso_datetime(pub_str).timestamp() if pub_str else 0.0
                return (-pub_ts, str(v.get("video_id", "")))

            sorted_v_list = sorted(v_list, key=_vid_key)
            in_scope_videos.extend(sorted_v_list[:videos_per_channel])
    else:
        # Window mode: published_at >= (now - days)
        cutoff_dt = now - timedelta(days=days)
        for v in all_videos:
            pub_str = v.get("published_at")
            if pub_str:
                pub_dt = parse_iso_datetime(pub_str)
                if pub_dt.tzinfo is None:
                    pub_dt = pub_dt.replace(tzinfo=timezone.utc)
                if pub_dt >= cutoff_dt:
                    in_scope_videos.append(v)

    # Calculate channels with/without data
    channels_with_vids = {v["channel_id"] for v in in_scope_videos}
    channels_without_data: List[ConsensusChannelWithoutData] = []
    for cid in valid_channel_ids:
        if cid not in channels_with_vids:
            channels_without_data.append(ConsensusChannelWithoutData(
                channel_id=cid,
                channel_name=known_channels_map[cid].get("channel_name", "Unknown Channel"),
            ))

    channels_with_data_count = len(valid_channel_ids) - len(channels_without_data)

    video_ids = [v["video_id"] for v in in_scope_videos]

    if not video_ids:
        return ChannelConsensusResponse(
            generated_at=now.isoformat(),
            meta=ConsensusMeta(
                mode=mode,
                days=days if mode == "window" else None,
                videos_per_channel=videos_per_channel if mode == "per_channel" else None,
                min_channels=min_channels,
                sort=sort,
                channels_requested=len(channel_ids),
                channels_with_data=channels_with_data_count,
                channels_without_data=channels_without_data,
                unknown_channel_ids=unknown_channel_ids,
                videos_in_scope=len(in_scope_videos),
                recommendations_in_scope=0,
            ),
            results=[],
        )

    # Build video_map for O(1) enrichment of recs
    video_map: Dict[str, Dict[str, Any]] = {}
    for v in in_scope_videos:
        cid = v["channel_id"]
        c_info = known_channels_map.get(cid, {})
        video_map[v["video_id"]] = {
            "channel_id": cid,
            "channel_name": c_info.get("channel_name", "Unknown Analyst"),
            "trust_weight": c_info.get("trust_weight", 1.0),
            "channel_thumbnail_url": c_info.get("channel_thumbnail_url"),
            "youtube_video_id": v.get("youtube_video_id", ""),
            "published_at": v.get("published_at", ""),
            "title": v.get("title", ""),
        }

    # Q2: Recommendations for in-scope videos
    all_recs: List[Dict[str, Any]] = []
    for i in range(20):
        res = (
            client.table("recommendations")
            .select("ticker, stock_name, sentiment, sentiment_score, conviction_level, conviction_score, target_price, catalyst_notes, video_id")
            .in_("video_id", video_ids)
            .range(i * page_size, (i + 1) * page_size - 1)
            .execute()
        )
        data = res.data or []
        all_recs.extend(data)
        if len(data) < page_size:
            break

    # Group recommendations by ticker
    ticker_groups: Dict[str, List[Dict[str, Any]]] = {}
    for rec in all_recs:
        ticker = (rec.get("ticker") or "").strip().upper()
        if not ticker:
            continue
        # Attach channel & video info
        vid = rec.get("video_id")
        v_meta = video_map.get(vid, {})
        rec["channel_id"] = v_meta.get("channel_id")
        rec["channel_name"] = v_meta.get("channel_name")
        rec["trust_weight"] = v_meta.get("trust_weight")
        rec["channel_thumbnail_url"] = v_meta.get("channel_thumbnail_url")
        rec["youtube_video_id"] = v_meta.get("youtube_video_id")
        rec["published_at"] = v_meta.get("published_at")
        rec["title"] = v_meta.get("title")

        if ticker not in ticker_groups:
            ticker_groups[ticker] = []
        ticker_groups[ticker].append(rec)

    # Compute consensus per ticker
    computed_stocks: List[ConsensusStock] = []
    for ticker, recs in ticker_groups.items():
        stock = compute_consensus_for_ticker(
            ticker=ticker,
            recs=recs,
            channel_map=video_map,
            now=now,
            min_channels=min_channels,
        )
        if stock is not None:
            computed_stocks.append(stock)

    # Buys, then neutrals, then sells. Within a side, rank by the selected objective.
    computed_stocks.sort(key=lambda s: consensus_rank_key(s, sort))

    results = computed_stocks[:limit]

    return ChannelConsensusResponse(
        generated_at=now.isoformat(),
        meta=ConsensusMeta(
            mode=mode,
            days=days if mode == "window" else None,
            videos_per_channel=videos_per_channel if mode == "per_channel" else None,
            min_channels=min_channels,
            sort=sort,
            channels_requested=len(channel_ids),
            channels_with_data=channels_with_data_count,
            channels_without_data=channels_without_data,
            unknown_channel_ids=unknown_channel_ids,
            videos_in_scope=len(in_scope_videos),
            recommendations_in_scope=len(all_recs),
        ),
        results=results,
    )


# --- Endpoint (Spec §C.1, §C.2) ---

@router.get("/channel-consensus", response_model=ChannelConsensusResponse)
async def get_channel_consensus(
    request: Request,
    response: Response,
    channel_ids: str = Query(..., description="Comma-separated UUIDs (1-100)"),
    mode: str = Query("window", description="Scope selector: 'window' or 'per_channel'"),
    days: int = Query(30, ge=1, le=90, description="Window mode: days"),
    videos_per_channel: int = Query(5, ge=1, le=20, description="Per-channel mode: videos per channel"),
    min_channels: int = Query(2, ge=1, description="Minimum channels threshold"),
    sort: str = Query("videos", description="Ranking strategy: 'videos', 'quality' or 'agreement'"),
    limit: int = Query(20, ge=1, le=50, description="Max stocks to return"),
):
    """Retrieve stock consensus across selected YouTube finance channels."""
    # 1. Validate mode & sort
    if mode not in ("window", "per_channel"):
        raise HTTPException(
            status_code=422,
            detail="Invalid mode: must be 'window' or 'per_channel'",
        )
    if sort not in ("agreement", "quality", "videos"):
        raise HTTPException(
            status_code=422,
            detail="Invalid sort: must be 'videos', 'agreement' or 'quality'",
        )

    # 2. Parse and validate channel_ids
    raw_ids = [c.strip() for c in channel_ids.split(",") if c.strip()]
    if not raw_ids or len(raw_ids) > 100:
        raise HTTPException(
            status_code=422,
            detail="Invalid channel_ids: must provide between 1 and 100 comma-separated UUIDs",
        )

    parsed_uuids: List[str] = []
    for raw_id in raw_ids:
        try:
            val = uuid.UUID(raw_id)
            parsed_uuids.append(str(val))
        except (ValueError, AttributeError):
            raise HTTPException(
                status_code=422,
                detail=f"Invalid channel_ids: '{raw_id}' is not a valid UUID",
            )

    # Deduplicate while preserving order
    deduped_channel_ids = list(dict.fromkeys(parsed_uuids))

    try:
        # Check cache (Spec §C.7)
        cache_key = _canonical_cache_key(
            channel_ids=deduped_channel_ids,
            mode=mode,
            days=days,
            videos_per_channel=videos_per_channel,
            min_channels=min_channels,
            sort=sort,
            limit=limit,
        )

        cached_data = await get_cache(cache_key)
        latest_extraction = await get_latest_extraction_time()

        if cached_data and latest_extraction:
            cache_updated = parse_iso_datetime(cached_data.get("last_updated"))
            latest_ext_dt = parse_iso_datetime(latest_extraction)
            if cache_updated >= latest_ext_dt:
                payload = cached_data["payload"]
                etag = f'W/"{payload.get("generated_at")}"'
                if request.headers.get("if-none-match") == etag:
                    return Response(status_code=304)
                response.headers["ETag"] = etag
                return payload

        # Calculate consensus
        result = await calculate_channel_consensus(
            channel_ids=deduped_channel_ids,
            mode=mode,
            days=days,
            videos_per_channel=videos_per_channel,
            min_channels=min_channels,
            sort=sort,
            limit=limit,
        )

        # Cache payload
        await set_cache(cache_key, result.model_dump())

        etag = f'W/"{result.generated_at}"'
        response.headers["ETag"] = etag
        return result

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error calculating channel consensus: {e}", exc_info=True)
        raise HTTPException(
            status_code=500,
            detail="Error calculating channel consensus",
        )
