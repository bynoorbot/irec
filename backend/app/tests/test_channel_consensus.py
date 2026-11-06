"""Unit and API tests for Channel Consensus (Spec §F.1, §F.2)."""

import math
import uuid
from datetime import datetime, timezone, timedelta
from typing import Dict, Any, List

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.channel_consensus_routes import (
    compute_consensus_for_ticker,
    calculate_channel_consensus,
    consensus_rank_key,
    _canonical_cache_key,
    _tier_for_score,
    _net_call_score,
    CallTier,
    ConsensusStock,
)

client = TestClient(app)


# ---------------------------------------------------------------------------
# §F.1 Backend Unit Tests — Aggregation Math (Pure, No DB)
# ---------------------------------------------------------------------------

@pytest.mark.parametrize(
    "score,expected_tier",
    [
        (2.00, "strong_buy"),
        (1.50, "strong_buy"),
        (1.49, "buy"),
        (0.50, "buy"),
        (0.49, "neutral"),
        (0.00, "neutral"),
        (-0.49, "neutral"),
        (-0.50, "sell"),
        (-1.49, "sell"),
        (-1.50, "strong_sell"),
        (-2.00, "strong_sell"),
    ],
)
def test_tier_for_score_boundaries(score, expected_tier):
    assert _tier_for_score(score) == expected_tier


def test_net_call_score_arithmetic():
    assert _net_call_score([(2.0, 1.0), (2.0, 1.0), (2.0, 1.0)]) == 2.0
    assert _net_call_score([(1.5, 1.0), (-1.5, 1.0)]) == 0.0
    assert _net_call_score([(1.5, 1.0), (1.5, 1.0), (-1.5, 1.0)]) == 0.5
    assert _net_call_score([(2.0, 2.0), (-2.0, 1.0), (1.0, 1.0)]) == 0.75
    assert _net_call_score([(-2.0, 2.0), (2.0, 1.0)]) == -0.67
    assert _net_call_score([(99.0, 1.0)]) == 2.0

def test_agreement_unanimous():
    """Case 1: 3 channels, sentiments [2, 2, 2] -> agreement_pct == 100, direction BUY."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {
        "c1": {"channel_name": "Channel 1", "trust_weight": 1.0},
        "c2": {"channel_name": "Channel 2", "trust_weight": 1.0},
        "c3": {"channel_name": "Channel 3", "trust_weight": 1.0},
    }
    recs = [
        {"ticker": "NVDA", "channel_id": "c1", "sentiment": 2, "sentiment_score": 2.0, "conviction_score": 80.0, "published_at": now.isoformat()},
        {"ticker": "NVDA", "channel_id": "c2", "sentiment": 2, "sentiment_score": 2.0, "conviction_score": 80.0, "published_at": now.isoformat()},
        {"ticker": "NVDA", "channel_id": "c3", "sentiment": 2, "sentiment_score": 2.0, "conviction_score": 80.0, "published_at": now.isoformat()},
    ]
    stock = compute_consensus_for_ticker("NVDA", recs, ch_map, now, min_channels=2)
    assert stock is not None
    assert stock.agreement_pct == 100
    assert stock.direction == "BUY"
    assert stock.consensus_sentiment == 2.0
    assert stock.net_call_score == 2.0
    assert stock.call_tier == "strong_buy"


def test_agreement_maximally_split():
    """Case 2: sentiments [2, -2] -> pstdev = 2.0 => agreement_pct == 0."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {
        "c1": {"channel_name": "Channel 1", "trust_weight": 1.0},
        "c2": {"channel_name": "Channel 2", "trust_weight": 1.0},
    }
    recs = [
        {"ticker": "TSLA", "channel_id": "c1", "sentiment": 2, "sentiment_score": 2.0, "conviction_score": 70.0, "published_at": now.isoformat()},
        {"ticker": "TSLA", "channel_id": "c2", "sentiment": -2, "sentiment_score": -2.0, "conviction_score": 70.0, "published_at": now.isoformat()},
    ]
    stock = compute_consensus_for_ticker("TSLA", recs, ch_map, now, min_channels=2)
    assert stock is not None
    assert stock.agreement_pct == 0
    assert stock.net_call_score == 0.0
    assert stock.call_tier == "neutral"
    assert stock.direction == "BUY"


def test_agreement_known_dispersion():
    """Case 3: sentiments [2, 1] -> pstdev = 0.5 => agreement_pct == 75."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {
        "c1": {"channel_name": "Channel 1", "trust_weight": 1.0},
        "c2": {"channel_name": "Channel 2", "trust_weight": 1.0},
    }
    recs = [
        {"ticker": "AAPL", "channel_id": "c1", "sentiment": 2, "sentiment_score": 2.0, "conviction_score": 60.0, "published_at": now.isoformat()},
        {"ticker": "AAPL", "channel_id": "c2", "sentiment": 1, "sentiment_score": 1.0, "conviction_score": 60.0, "published_at": now.isoformat()},
    ]
    stock = compute_consensus_for_ticker("AAPL", recs, ch_map, now, min_channels=2)
    assert stock is not None
    assert stock.agreement_pct == 75
    assert stock.net_call_score == 1.5
    assert stock.call_tier == "strong_buy"


def test_trust_weighting():
    """Case 4: ch A (trust 2.0, sentiment -2), ch B (trust 1.0, sentiment +2) -> consensus_sentiment ≈ -0.67, direction SELL."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {
        "cA": {"channel_name": "Bearish Pro", "trust_weight": 2.0},
        "cB": {"channel_name": "Bullish Casual", "trust_weight": 1.0},
    }
    recs = [
        {"ticker": "MSFT", "channel_id": "cA", "sentiment": -2, "sentiment_score": -2.0, "conviction_score": 75.0, "published_at": now.isoformat()},
        {"ticker": "MSFT", "channel_id": "cB", "sentiment": 2, "sentiment_score": 2.0, "conviction_score": 75.0, "published_at": now.isoformat()},
    ]
    stock = compute_consensus_for_ticker("MSFT", recs, ch_map, now, min_channels=2)
    assert stock is not None
    # (-2*2 + 2*1) / 3 = -2/3 ≈ -0.67
    assert stock.consensus_sentiment == -0.67
    assert stock.net_call_score == -0.67
    assert stock.call_tier == "sell"
    assert stock.direction == "SELL"


def test_weight_fallback():
    """Case 5: channel with trust_weight = None is treated as 1.0."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {
        "c1": {"channel_name": "Channel 1", "trust_weight": None},
        "c2": {"channel_name": "Channel 2", "trust_weight": 1.0},
    }
    recs = [
        {"ticker": "AMZN", "channel_id": "c1", "sentiment": 2, "sentiment_score": 2.0, "conviction_score": 70.0, "published_at": now.isoformat()},
        {"ticker": "AMZN", "channel_id": "c2", "sentiment": 0, "sentiment_score": 0.0, "conviction_score": 70.0, "published_at": now.isoformat()},
    ]
    stock = compute_consensus_for_ticker("AMZN", recs, ch_map, now, min_channels=2)
    assert stock is not None
    # (2*1 + 0*1) / 2 = 1.0
    assert stock.consensus_sentiment == 1.0
    assert stock.net_call_score == 1.0
    assert stock.call_tier == "buy"


def test_continuous_score_preference():
    """Case 6: rec with sentiment=1, sentiment_score=1.8; conviction_level=5, conviction_score=92 uses 1.8 and 92."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {
        "c1": {"channel_name": "Channel 1", "trust_weight": 1.0},
    }
    recs = [
        {
            "ticker": "GOOG",
            "channel_id": "c1",
            "sentiment": 1,
            "sentiment_score": 1.8,
            "conviction_level": 5,
            "conviction_score": 92.0,
            "published_at": now.isoformat(),
        }
    ]
    stock = compute_consensus_for_ticker("GOOG", recs, ch_map, now, min_channels=1)
    assert stock is not None
    assert stock.consensus_sentiment == 1.8
    assert stock.net_call_score == 1.8
    assert stock.call_tier == "strong_buy"
    assert stock.avg_conviction == 92.0


def test_single_rec_single_channel():
    """Case 7: 1 rec -> agreement_pct == 100, channel_count == 1; eligible only when min_channels == 1; quality multiplier 0.60 applied (BUY)."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {
        "c1": {"channel_name": "Lone Channel", "trust_weight": 1.0},
    }
    recs = [
        {
            "ticker": "AMD",
            "channel_id": "c1",
            "sentiment": 2,
            "sentiment_score": 2.0,
            "conviction_score": 100.0,
            "published_at": now.isoformat(),
        }
    ]
    # Ineligible when min_channels == 2
    assert compute_consensus_for_ticker("AMD", recs, ch_map, now, min_channels=2) is None

    # Eligible when min_channels == 1
    stock = compute_consensus_for_ticker("AMD", recs, ch_map, now, min_channels=1)
    assert stock is not None
    assert stock.channel_count == 1
    assert stock.agreement_pct == 100
    # raw score before multiplier:
    # sentiment_score = 100, avg_conviction = 100, agreement_pct = 100, recency = 100, momentum = 75
    # raw = 0.25*100 + 0.20*100 + 0.20*100 + 0.20*100 + 0.15*75 = 25 + 20 + 20 + 20 + 11.25 = 96.25
    # multiplier = 0.60 => 96.25 * 0.60 = 57.75 => int = 57
    assert stock.quality_score == 57
    assert stock.net_call_score == 2.0
    assert stock.call_tier == "strong_buy"


def test_min_channels_filter():
    """Case 8: ticker with 1 channel, min_channels=2 -> excluded from results."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {"c1": {"channel_name": "Channel 1", "trust_weight": 1.0}}
    recs = [
        {"ticker": "META", "channel_id": "c1", "sentiment": 2, "conviction_score": 80.0, "published_at": now.isoformat()}
    ]
    stock = compute_consensus_for_ticker("META", recs, ch_map, now, min_channels=2)
    assert stock is None


def test_dissent_and_stance():
    """Case 9: consensus BUY; channels at +2, +1, -1, 0. Stances agree/agree/dissent/neutral; dissent lists -1 then 0."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {
        "c_bull2": {"channel_name": "Bull 2", "trust_weight": 1.0},
        "c_bull1": {"channel_name": "Bull 1", "trust_weight": 1.0},
        "c_bear1": {"channel_name": "Bear 1", "trust_weight": 1.0},
        "c_neut0": {"channel_name": "Neutral 0", "trust_weight": 1.0},
    }
    recs = [
        {"ticker": "COIN", "channel_id": "c_bull2", "sentiment": 2, "conviction_score": 80.0, "published_at": now.isoformat()},
        {"ticker": "COIN", "channel_id": "c_bull1", "sentiment": 1, "conviction_score": 80.0, "published_at": now.isoformat()},
        {"ticker": "COIN", "channel_id": "c_bear1", "sentiment": -1, "conviction_score": 80.0, "published_at": now.isoformat()},
        {"ticker": "COIN", "channel_id": "c_neut0", "sentiment": 0, "conviction_score": 80.0, "published_at": now.isoformat()},
    ]
    # Weighted sentiment sum = 2 + 1 - 1 + 0 = 2.0 / 4 = 0.50 => BUY
    stock = compute_consensus_for_ticker("COIN", recs, ch_map, now, min_channels=2)
    assert stock is not None
    assert stock.direction == "BUY"
    assert stock.net_call_score == 0.5
    assert stock.call_tier == "buy"

    stance_by_id = {c.channel_id: c.stance for c in stock.channels}
    assert stance_by_id["c_bull2"] == "agree"
    assert stance_by_id["c_bull1"] == "agree"
    assert stance_by_id["c_bear1"] == "dissent"
    assert stance_by_id["c_neut0"] == "neutral"

    # dissent lists the -1 then the 0 (ordered by |sentiment| desc)
    assert len(stock.dissent) == 2
    assert stock.dissent[0].channel_id == "c_bear1"
    assert stock.dissent[0].sentiment == -1.0
    assert stock.dissent[1].channel_id == "c_neut0"
    assert stock.dissent[1].sentiment == 0.0


def test_best_source_video():
    """Case 10: Best source video: agreeing recs conviction 70 (newer) vs 90 (older) picks 90; tie-conviction picks latest published_at."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    t_older = (now - timedelta(days=5)).isoformat()
    t_newer = now.isoformat()

    ch_map = {
        "c1": {"channel_name": "Channel 1", "trust_weight": 1.0},
        "c2": {"channel_name": "Channel 2", "trust_weight": 1.0},
    }
    recs = [
        {"ticker": "PLTR", "channel_id": "c1", "sentiment": 2, "conviction_score": 70.0, "published_at": t_newer, "youtube_video_id": "vid_newer", "title": "Newer"},
        {"ticker": "PLTR", "channel_id": "c2", "sentiment": 2, "conviction_score": 90.0, "published_at": t_older, "youtube_video_id": "vid_older", "title": "Older High Conviction"},
    ]
    stock = compute_consensus_for_ticker("PLTR", recs, ch_map, now, min_channels=2)
    assert stock is not None
    assert stock.best_source_video is not None
    assert stock.best_source_video.youtube_video_id == "vid_older"

    # Tie on conviction -> latest published_at wins
    recs_tie = [
        {"ticker": "PLTR", "channel_id": "c1", "sentiment": 2, "conviction_score": 85.0, "published_at": t_newer, "youtube_video_id": "vid_tie_newer", "title": "Tie Newer"},
        {"ticker": "PLTR", "channel_id": "c2", "sentiment": 2, "conviction_score": 85.0, "published_at": t_older, "youtube_video_id": "vid_tie_older", "title": "Tie Older"},
    ]
    stock_tie = compute_consensus_for_ticker("PLTR", recs_tie, ch_map, now, min_channels=2)
    assert stock_tie is not None
    assert stock_tie.best_source_video.youtube_video_id == "vid_tie_newer"


def test_ranking_difference():
    """Case 11: Stock X (high agreement, low conviction, stale) vs Stock Y (moderate agreement, high conviction, fresh).
    sort=agreement -> X first; sort=quality -> Y first. Thesis of the feature.
    """
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    stale_date = (now - timedelta(days=25)).isoformat()
    fresh_date = now.isoformat()

    ch_map = {
        "c1": {"channel_name": "Channel 1", "trust_weight": 1.0},
        "c2": {"channel_name": "Channel 2", "trust_weight": 1.0},
        "c3": {"channel_name": "Channel 3", "trust_weight": 1.0},
        "c4": {"channel_name": "Channel 4", "trust_weight": 1.0},
    }

    # Stock X: unanimous agreement (sentiment 2, 2, 2, 2), but low conviction (30) and stale (25 days ago)
    recs_x = [
        {"ticker": "STKX", "channel_id": f"c{i}", "sentiment": 2, "sentiment_score": 2.0, "conviction_score": 30.0, "published_at": stale_date}
        for i in range(1, 5)
    ]
    stock_x = compute_consensus_for_ticker("STKX", recs_x, ch_map, now, min_channels=2)
    assert stock_x is not None
    assert stock_x.agreement_pct == 100
    assert stock_x.call_tier == "strong_buy"

    # Stock Y: moderate agreement (sentiments 2, 2, 1, 1), high conviction (95) and fresh (today)
    recs_y = [
        {"ticker": "STKY", "channel_id": "c1", "sentiment": 2, "sentiment_score": 2.0, "conviction_score": 95.0, "published_at": fresh_date},
        {"ticker": "STKY", "channel_id": "c2", "sentiment": 2, "sentiment_score": 2.0, "conviction_score": 95.0, "published_at": fresh_date},
        {"ticker": "STKY", "channel_id": "c3", "sentiment": 1, "sentiment_score": 1.0, "conviction_score": 95.0, "published_at": fresh_date},
        {"ticker": "STKY", "channel_id": "c4", "sentiment": 1, "sentiment_score": 1.0, "conviction_score": 95.0, "published_at": fresh_date},
    ]
    stock_y = compute_consensus_for_ticker("STKY", recs_y, ch_map, now, min_channels=2)
    assert stock_y is not None
    assert stock_y.agreement_pct == 75
    assert stock_y.call_tier == "strong_buy"

    # Check ranking under sort=agreement
    ranked_by_agreement = sorted([stock_x, stock_y], key=lambda s: consensus_rank_key(s, "agreement"))
    assert ranked_by_agreement[0].ticker == "STKX"

    # Check ranking under sort=quality
    ranked_by_quality = sorted([stock_x, stock_y], key=lambda s: consensus_rank_key(s, "quality"))
    assert ranked_by_quality[0].ticker == "STKY"


def test_buys_rank_before_sells_even_when_the_sell_scores_higher():
    """A strong sell never slots between buys. Sides are separate orders."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    fresh = now.isoformat()
    stale = (now - timedelta(days=25)).isoformat()
    ch_map = {
        "c1": {"channel_name": "Channel 1", "trust_weight": 1.0},
        "c2": {"channel_name": "Channel 2", "trust_weight": 1.0},
    }
    buy = compute_consensus_for_ticker(
        "WEAK",
        [
            {"ticker": "WEAK", "channel_id": "c1", "sentiment": 0.6, "sentiment_score": 0.6, "conviction_score": 40.0, "published_at": stale},
            {"ticker": "WEAK", "channel_id": "c2", "sentiment": 0.6, "sentiment_score": 0.6, "conviction_score": 40.0, "published_at": stale},
        ],
        ch_map,
        now,
        min_channels=2,
    )
    sell = compute_consensus_for_ticker(
        "STRONG",
        [
            {"ticker": "STRONG", "channel_id": "c1", "sentiment": -2, "sentiment_score": -2.0, "conviction_score": 95.0, "published_at": fresh},
            {"ticker": "STRONG", "channel_id": "c2", "sentiment": -2, "sentiment_score": -2.0, "conviction_score": 95.0, "published_at": fresh},
        ],
        ch_map,
        now,
        min_channels=2,
    )
    assert buy is not None and sell is not None
    assert buy.consensus_sentiment >= 0.5
    assert sell.consensus_sentiment <= -0.5
    assert buy.call_tier == "buy"
    assert sell.call_tier == "strong_sell"
    assert sell.quality_score > buy.quality_score

    for sort in ("quality", "agreement"):
        ranked = sorted([sell, buy], key=lambda s: consensus_rank_key(s, sort))
        assert [s.ticker for s in ranked] == ["WEAK", "STRONG"]


def test_tie_breaking():
    """Case 12: Two stocks identical on all sort keys except ticker -> ticker asc total order."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {
        "c1": {"channel_name": "Channel 1", "trust_weight": 1.0},
        "c2": {"channel_name": "Channel 2", "trust_weight": 1.0},
    }
    recs_b = [
        {"ticker": "BBB", "channel_id": "c1", "sentiment": 2, "conviction_score": 80.0, "published_at": now.isoformat()},
        {"ticker": "BBB", "channel_id": "c2", "sentiment": 2, "conviction_score": 80.0, "published_at": now.isoformat()},
    ]
    recs_a = [
        {"ticker": "AAA", "channel_id": "c1", "sentiment": 2, "conviction_score": 80.0, "published_at": now.isoformat()},
        {"ticker": "AAA", "channel_id": "c2", "sentiment": 2, "conviction_score": 80.0, "published_at": now.isoformat()},
    ]
    stock_b = compute_consensus_for_ticker("BBB", recs_b, ch_map, now, min_channels=2)
    stock_a = compute_consensus_for_ticker("AAA", recs_a, ch_map, now, min_channels=2)
    assert stock_b is not None and stock_a is not None

    ranked = sorted([stock_b, stock_a], key=lambda s: consensus_rank_key(s, "agreement"))
    assert ranked[0].ticker == "AAA"
    assert ranked[1].ticker == "BBB"


def test_empty_recs():
    """Case 13: Empty recs -> returns None / empty results, empty ticker string skipped."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {"c1": {"channel_name": "C1", "trust_weight": 1.0}}
    assert compute_consensus_for_ticker("", [], ch_map, now, min_channels=1) is None
    assert compute_consensus_for_ticker("   ", [{"ticker": " ", "channel_id": "c1"}], ch_map, now, min_channels=1) is None
    assert compute_consensus_for_ticker("AAPL", [], ch_map, now, min_channels=1) is None


def test_recency_momentum_sanity():
    """Case 14: All recs today vs all recs 30d ago: recency ≈ 100 vs ≈ exp(-30/7)*100 ≈ 1.38; momentum 75 (only-recent)."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {
        "c1": {"channel_name": "Channel 1", "trust_weight": 1.0},
        "c2": {"channel_name": "Channel 2", "trust_weight": 1.0},
    }
    today_iso = now.isoformat()
    old_iso = (now - timedelta(days=30)).isoformat()

    recs_today = [
        {"ticker": "TODAY", "channel_id": "c1", "sentiment": 2, "conviction_score": 80.0, "published_at": today_iso},
        {"ticker": "TODAY", "channel_id": "c2", "sentiment": 2, "conviction_score": 80.0, "published_at": today_iso},
    ]
    stock_today = compute_consensus_for_ticker("TODAY", recs_today, ch_map, now, min_channels=2)
    assert stock_today is not None

    recs_old = [
        {"ticker": "OLD", "channel_id": "c1", "sentiment": 2, "conviction_score": 80.0, "published_at": old_iso},
        {"ticker": "OLD", "channel_id": "c2", "sentiment": 2, "conviction_score": 80.0, "published_at": old_iso},
    ]
    stock_old = compute_consensus_for_ticker("OLD", recs_old, ch_map, now, min_channels=2)
    assert stock_old is not None

    # Quality score for today should be significantly higher due to recency and momentum
    assert stock_today.quality_score > stock_old.quality_score


def test_strong_buy_outranks_buy_under_both_sorts():
    """E.2.1: Strong Buy outranks Buy under both sort=quality and sort=agreement."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    stale = (now - timedelta(days=25)).isoformat()
    fresh = now.isoformat()
    ch_map = {
        "c1": {"channel_name": "Channel 1", "trust_weight": 1.0},
        "c2": {"channel_name": "Channel 2", "trust_weight": 1.0},
    }
    # Stock SB: two channels at sentiment_score 1.8, low conviction (30), stale (25 days)
    sb = compute_consensus_for_ticker(
        "SB",
        [
            {"ticker": "SB", "channel_id": "c1", "sentiment": 2, "sentiment_score": 1.8, "conviction_score": 30.0, "published_at": stale},
            {"ticker": "SB", "channel_id": "c2", "sentiment": 2, "sentiment_score": 1.8, "conviction_score": 30.0, "published_at": stale},
        ],
        ch_map,
        now,
        min_channels=2,
    )
    # Stock BUY: two channels at 0.6, conviction 95, fresh
    buy = compute_consensus_for_ticker(
        "BUYSTK",
        [
            {"ticker": "BUYSTK", "channel_id": "c1", "sentiment": 1, "sentiment_score": 0.6, "conviction_score": 95.0, "published_at": fresh},
            {"ticker": "BUYSTK", "channel_id": "c2", "sentiment": 1, "sentiment_score": 0.6, "conviction_score": 95.0, "published_at": fresh},
        ],
        ch_map,
        now,
        min_channels=2,
    )
    assert sb is not None and buy is not None
    assert sb.quality_score < buy.quality_score
    assert sb.call_tier == "strong_buy"
    assert buy.call_tier == "buy"
    for sort in ("quality", "agreement"):
        ranked = sorted([buy, sb], key=lambda s: consensus_rank_key(s, sort))
        assert ranked[0].ticker == sb.ticker


def test_equal_weight_buy_sell_cancels_to_neutral():
    """E.2.2: Equal-weight buy/sell cancels to Neutral."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {
        "c1": {"channel_name": "Channel 1", "trust_weight": 1.0},
        "c2": {"channel_name": "Channel 2", "trust_weight": 1.0},
    }
    recs = [
        {"ticker": "NEUT", "channel_id": "c1", "sentiment": 2, "sentiment_score": 1.5, "conviction_score": 70.0, "published_at": now.isoformat()},
        {"ticker": "NEUT", "channel_id": "c2", "sentiment": -2, "sentiment_score": -1.5, "conviction_score": 70.0, "published_at": now.isoformat()},
    ]
    stock = compute_consensus_for_ticker("NEUT", recs, ch_map, now, min_channels=2)
    assert stock is not None
    assert stock.net_call_score == 0.0
    assert stock.call_tier == "neutral"
    assert stock.direction == "BUY"
    assert stock.agreement_pct == 25


def test_multiple_videos_single_channel_cannot_pump():
    """E.2.3: Four videos from one channel do not outweigh one video from another."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {
        "cA": {"channel_name": "Channel A", "trust_weight": 1.0},
        "cB": {"channel_name": "Channel B", "trust_weight": 1.0},
    }
    recs = [
        {"ticker": "PUMP", "channel_id": "cA", "sentiment": 2, "sentiment_score": 2.0, "conviction_score": 80.0, "published_at": now.isoformat()}
        for _ in range(4)
    ] + [
        {"ticker": "PUMP", "channel_id": "cB", "sentiment": -2, "sentiment_score": -2.0, "conviction_score": 80.0, "published_at": now.isoformat()}
    ]
    stock = compute_consensus_for_ticker("PUMP", recs, ch_map, now, min_channels=2)
    assert stock is not None
    assert stock.mention_count == 5
    assert stock.channel_count == 2
    assert stock.net_call_score == 0.0
    assert stock.call_tier == "neutral"
    assert stock.consensus_sentiment == 1.2


def test_agreeing_video_count_only_counts_direction_matching_calls():
    """Agreeing videos: BUY stock counts only videos at >= +0.5; dissent and neutral videos do not count."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {f"c{i}": {"channel_name": f"Ch {i}", "trust_weight": 1.0} for i in range(1, 5)}
    recs = [
        {"ticker": "AGREE", "channel_id": "c1", "sentiment": 2, "sentiment_score": 2.0, "conviction_score": 80.0, "published_at": now.isoformat()},
        {"ticker": "AGREE", "channel_id": "c2", "sentiment": 1, "sentiment_score": 1.0, "conviction_score": 80.0, "published_at": now.isoformat()},
        {"ticker": "AGREE", "channel_id": "c3", "sentiment": -1, "sentiment_score": -1.0, "conviction_score": 80.0, "published_at": now.isoformat()},
        {"ticker": "AGREE", "channel_id": "c4", "sentiment": 0, "sentiment_score": 0.2, "conviction_score": 80.0, "published_at": now.isoformat()},
    ]
    stock = compute_consensus_for_ticker("AGREE", recs, ch_map, now, min_channels=2)
    assert stock is not None
    assert stock.direction == "BUY"
    assert stock.mention_count == 4
    assert stock.agreeing_video_count == 2


def test_videos_sort_ranks_by_agreeing_videos_before_tier():
    """sort=videos: a broader Buy with more agreeing videos outranks a narrow Strong Buy."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {f"c{i}": {"channel_name": f"Ch {i}", "trust_weight": 1.0} for i in range(1, 4)}
    many_recs = [
        {"ticker": "MANY", "channel_id": f"c{i}", "sentiment": 1, "sentiment_score": 1.0, "conviction_score": 80.0, "published_at": now.isoformat()}
        for i in range(1, 4) for _ in range(3)
    ]
    few_recs = [
        {"ticker": "FEW", "channel_id": f"c{i}", "sentiment": 2, "sentiment_score": 2.0, "conviction_score": 80.0, "published_at": now.isoformat()}
        for i in range(1, 3)
    ]
    many = compute_consensus_for_ticker("MANY", many_recs, ch_map, now, min_channels=2)
    few = compute_consensus_for_ticker("FEW", few_recs, ch_map, now, min_channels=2)
    assert many is not None and few is not None
    assert many.agreeing_video_count == 9
    assert few.agreeing_video_count == 2
    assert many.call_tier == "buy"
    assert few.call_tier == "strong_buy"

    by_videos = sorted([few, many], key=lambda s: consensus_rank_key(s, "videos"))
    assert by_videos[0].ticker == "MANY"
    # Tier-first sorts keep their previous behaviour.
    by_quality = sorted([many, few], key=lambda s: consensus_rank_key(s, "quality"))
    assert by_quality[0].ticker == "FEW"


def test_work_table_rows():
    """E.2.4: Rows 1, 2, 3, 5, 8 from §B work table."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map_3 = {f"c{i}": {"channel_name": f"Ch {i}", "trust_weight": 1.0} for i in range(1, 4)}

    # Row 1: Unanimous strong buy, 3 channels (+2, +2, +2)
    recs_r1 = [
        {"ticker": "R1", "channel_id": f"c{i}", "sentiment": 2, "sentiment_score": 2.0, "conviction_score": 80.0, "published_at": now.isoformat()}
        for i in range(1, 4)
    ]
    s1 = compute_consensus_for_ticker("R1", recs_r1, ch_map_3, now, min_channels=2)
    assert s1 is not None
    assert s1.net_call_score == 2.0
    assert s1.call_tier == "strong_buy"
    assert s1.direction == "BUY"

    # Row 2: Unanimous strong sell, 3 channels (-2, -2, -2)
    recs_r2 = [
        {"ticker": "R2", "channel_id": f"c{i}", "sentiment": -2, "sentiment_score": -2.0, "conviction_score": 80.0, "published_at": now.isoformat()}
        for i in range(1, 4)
    ]
    s2 = compute_consensus_for_ticker("R2", recs_r2, ch_map_3, now, min_channels=2)
    assert s2 is not None
    assert s2.net_call_score == -2.0
    assert s2.call_tier == "strong_sell"
    assert s2.direction == "SELL"

    # Row 3: 2 buys + 1 sell, equal magnitude (+1.5, +1.5, -1.5)
    recs_r3 = [
        {"ticker": "R3", "channel_id": "c1", "sentiment": 2, "sentiment_score": 1.5, "conviction_score": 80.0, "published_at": now.isoformat()},
        {"ticker": "R3", "channel_id": "c2", "sentiment": 2, "sentiment_score": 1.5, "conviction_score": 80.0, "published_at": now.isoformat()},
        {"ticker": "R3", "channel_id": "c3", "sentiment": -2, "sentiment_score": -1.5, "conviction_score": 80.0, "published_at": now.isoformat()},
    ]
    s3 = compute_consensus_for_ticker("R3", recs_r3, ch_map_3, now, min_channels=2)
    assert s3 is not None
    assert s3.net_call_score == 0.50
    assert s3.call_tier == "buy"
    assert s3.direction == "BUY"

    # Row 5: Trust-weighted mix: +2 (w=2), -2 (w=1), +1 (w=1) -> 3/4 = +0.75
    ch_map_tw = {
        "c1": {"channel_name": "Ch 1", "trust_weight": 2.0},
        "c2": {"channel_name": "Ch 2", "trust_weight": 1.0},
        "c3": {"channel_name": "Ch 3", "trust_weight": 1.0},
    }
    recs_r5 = [
        {"ticker": "R5", "channel_id": "c1", "sentiment": 2, "sentiment_score": 2.0, "conviction_score": 80.0, "published_at": now.isoformat()},
        {"ticker": "R5", "channel_id": "c2", "sentiment": -2, "sentiment_score": -2.0, "conviction_score": 80.0, "published_at": now.isoformat()},
        {"ticker": "R5", "channel_id": "c3", "sentiment": 1, "sentiment_score": 1.0, "conviction_score": 80.0, "published_at": now.isoformat()},
    ]
    s5 = compute_consensus_for_ticker("R5", recs_r5, ch_map_tw, now, min_channels=2)
    assert s5 is not None
    assert s5.net_call_score == 0.75
    assert s5.call_tier == "buy"
    assert s5.direction == "BUY"

    # Row 8: Single channel (+1.8) eligible only at min_channels=1
    ch_map_single = {"c1": {"channel_name": "Ch 1", "trust_weight": 1.0}}
    recs_r8 = [
        {"ticker": "R8", "channel_id": "c1", "sentiment": 2, "sentiment_score": 1.8, "conviction_score": 80.0, "published_at": now.isoformat()}
    ]
    assert compute_consensus_for_ticker("R8", recs_r8, ch_map_single, now, min_channels=2) is None
    s8 = compute_consensus_for_ticker("R8", recs_r8, ch_map_single, now, min_channels=1)
    assert s8 is not None
    assert s8.net_call_score == 1.80
    assert s8.call_tier == "strong_buy"
    assert s8.direction == "BUY"


def test_tier_direction_consistency_property():
    """E.2.5: Tier/direction consistency property over a grid of sentiments."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch_map = {
        "c1": {"channel_name": "Ch 1", "trust_weight": 1.0},
        "c2": {"channel_name": "Ch 2", "trust_weight": 1.0},
    }
    sentiments_grid = [-2.0, -1.5, -0.5, 0.0, 0.5, 1.5, 2.0]
    for s1 in sentiments_grid:
        for s2 in sentiments_grid:
            recs = [
                {"ticker": "GRID", "channel_id": "c1", "sentiment": int(s1), "sentiment_score": s1, "conviction_score": 75.0, "published_at": now.isoformat()},
                {"ticker": "GRID", "channel_id": "c2", "sentiment": int(s2), "sentiment_score": s2, "conviction_score": 75.0, "published_at": now.isoformat()},
            ]
            stock = compute_consensus_for_ticker("GRID", recs, ch_map, now, min_channels=2)
            assert stock is not None
            assert _tier_for_score(stock.net_call_score) == stock.call_tier
            if stock.call_tier in ("sell", "strong_sell"):
                assert stock.direction == "SELL"
            elif stock.call_tier in ("buy", "strong_buy"):
                assert stock.direction == "BUY"
            else:
                assert stock.direction == ("BUY" if stock.net_call_score >= 0 else "SELL")


# ---------------------------------------------------------------------------
# §F.2 Backend API Tests (Mocked Supabase Client)
# ---------------------------------------------------------------------------

class MockSupabaseQuery:
    def __init__(self, table_name: str, rows: List[Dict[str, Any]], client: "MockSupabaseClient"):
        self.table_name = table_name
        self.rows = list(rows)
        self.client = client

    def select(self, *args, **kwargs):
        return self

    def in_(self, col: str, vals: List[Any]):
        self.rows = [r for r in self.rows if r.get(col) in vals]
        return self

    def eq(self, col: str, val: Any):
        self.rows = [r for r in self.rows if r.get(col) == val]
        return self

    def order(self, col: str, desc: bool = False):
        self.rows.sort(key=lambda r: r.get(col) or "", reverse=desc)
        return self

    def range(self, start: int, end: int):
        self.rows = self.rows[start : end + 1]
        return self

    def limit(self, count: int):
        self.rows = self.rows[:count]
        return self

    def execute(self):
        self.client.record_query(self.table_name)
        class Response:
            def __init__(self, data):
                self.data = data
        return Response(self.rows)


class MockSupabaseClient:
    def __init__(self, channels: List[Dict[str, Any]], videos: List[Dict[str, Any]], recs: List[Dict[str, Any]]):
        self.channels = channels
        self.videos = videos
        self.recommendations = recs
        self.api_cache: Dict[str, Dict[str, Any]] = {}
        self.query_counts: Dict[str, int] = {}

    def record_query(self, table: str):
        self.query_counts[table] = self.query_counts.get(table, 0) + 1

    def table(self, table_name: str):
        if table_name == "channels":
            return MockSupabaseQuery("channels", self.channels, self)
        elif table_name == "videos":
            return MockSupabaseQuery("videos", self.videos, self)
        elif table_name == "recommendations":
            return MockSupabaseQuery("recommendations", self.recommendations, self)
        elif table_name == "api_cache":
            mock = self
            class CacheQuery:
                def __init__(self):
                    self._key = None

                def select(self, *args, **kwargs):
                    return self

                def eq(self, col: str, val: Any):
                    self._key = val
                    return self

                def execute(self):
                    mock.record_query("api_cache")
                    class Resp:
                        def __init__(self, data):
                            self.data = data
                    if self._key in mock.api_cache:
                        return Resp([mock.api_cache[self._key]])
                    return Resp([])

                def upsert(self, record: Dict[str, Any]):
                    mock.api_cache[record["cache_key"]] = record
                    class UpsertExec:
                        def execute(self_inner):
                            return None
                    return UpsertExec()

            return CacheQuery()
        raise ValueError(f"Unknown table {table_name}")


def test_canonical_cache_key():
    """F.2 (f): param canonicalisation: channel_ids=B,A and A,B produce the same cache key."""
    key1 = _canonical_cache_key(["B", "A"], "window", 30, 5, 2, "agreement", 20)
    key2 = _canonical_cache_key(["A", "B"], "window", 30, 5, 2, "agreement", 20)
    key3 = _canonical_cache_key("B, A", "window", 30, 5, 2, "agreement", 20)
    assert key1 == key2 == key3
    assert key1.startswith("aura_channel_consensus_v4_")
    v2_format = f"aura_channel_consensus_v2_{key1[len('aura_channel_consensus_v4_'):]}"
    assert key1 != v2_format


def test_api_schema_and_modes(monkeypatch):
    """F.2 (a): 200 + schema shape for both window and per_channel modes."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch1 = str(uuid.uuid4())
    ch2 = str(uuid.uuid4())

    mock_db = MockSupabaseClient(
        channels=[
            {"channel_id": ch1, "channel_name": "Channel 1", "trust_weight": 1.5, "channel_thumbnail_url": None},
            {"channel_id": ch2, "channel_name": "Channel 2", "trust_weight": 1.0, "channel_thumbnail_url": None},
        ],
        videos=[
            {"video_id": "v1", "channel_id": ch1, "youtube_video_id": "yt1", "published_at": now.isoformat(), "title": "Vid 1"},
            {"video_id": "v2", "channel_id": ch2, "youtube_video_id": "yt2", "published_at": now.isoformat(), "title": "Vid 2"},
        ],
        recs=[
            {"ticker": "NVDA", "stock_name": "NVIDIA Corp", "sentiment": 2, "sentiment_score": 2.0, "conviction_score": 85.0, "target_price": 180.0, "catalyst_notes": "AI strong", "video_id": "v1"},
            {"ticker": "NVDA", "stock_name": "NVIDIA Corp", "sentiment": 1, "sentiment_score": 1.5, "conviction_score": 80.0, "target_price": 190.0, "catalyst_notes": "Data center", "video_id": "v2"},
        ],
    )

    async def mock_none():
        return None

    monkeypatch.setattr("app.channel_consensus_routes._get_client", lambda: mock_db)
    monkeypatch.setattr("app.database._get_client", lambda: mock_db)
    monkeypatch.setattr("app.channel_consensus_routes.get_latest_extraction_time", mock_none)

    # 1. Window mode
    resp_window = client.get(f"/api/v1/channel-consensus?channel_ids={ch1},{ch2}&mode=window&days=30")
    assert resp_window.status_code == 200
    data_w = resp_window.json()
    assert "generated_at" in data_w
    assert data_w["meta"]["mode"] == "window"
    assert data_w["meta"]["days"] == 30
    assert data_w["meta"]["videos_per_channel"] is None
    assert data_w["meta"]["channels_requested"] == 2
    assert data_w["meta"]["channels_with_data"] == 2
    assert data_w["meta"]["videos_in_scope"] == 2
    assert data_w["meta"]["recommendations_in_scope"] == 2
    assert len(data_w["results"]) == 1
    res0 = data_w["results"][0]
    assert res0["ticker"] == "NVDA"
    assert res0["channel_count"] == 2
    assert res0["direction"] == "BUY"
    assert res0["net_call_score"] == 1.8
    assert res0["call_tier"] == "strong_buy"
    assert res0["best_source_video"] is not None

    # 2. Per-channel mode
    resp_pc = client.get(f"/api/v1/channel-consensus?channel_ids={ch1},{ch2}&mode=per_channel&videos_per_channel=5")
    assert resp_pc.status_code == 200
    data_pc = resp_pc.json()
    assert data_pc["meta"]["mode"] == "per_channel"
    assert data_pc["meta"]["days"] is None
    assert data_pc["meta"]["videos_per_channel"] == 5


def test_api_per_channel_limit(monkeypatch):
    """F.2 (b): per-channel mode keeps <= N videos per channel (e.g. 10 and 2 videos with N=3 => 3+2 = 5 videos)."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch1 = str(uuid.uuid4())
    ch2 = str(uuid.uuid4())

    vids = []
    # 10 videos for ch1
    for i in range(10):
        vids.append({
            "video_id": f"v1_{i}",
            "channel_id": ch1,
            "youtube_video_id": f"yt1_{i}",
            "published_at": (now - timedelta(days=i)).isoformat(),
            "title": f"Ch1 Vid {i}",
        })
    # 2 videos for ch2
    for i in range(2):
        vids.append({
            "video_id": f"v2_{i}",
            "channel_id": ch2,
            "youtube_video_id": f"yt2_{i}",
            "published_at": (now - timedelta(days=i)).isoformat(),
            "title": f"Ch2 Vid {i}",
        })

    mock_db = MockSupabaseClient(
        channels=[
            {"channel_id": ch1, "channel_name": "Channel 1", "trust_weight": 1.0, "channel_thumbnail_url": None},
            {"channel_id": ch2, "channel_name": "Channel 2", "trust_weight": 1.0, "channel_thumbnail_url": None},
        ],
        videos=vids,
        recs=[],
    )

    async def mock_none():
        return None

    monkeypatch.setattr("app.channel_consensus_routes._get_client", lambda: mock_db)
    monkeypatch.setattr("app.database._get_client", lambda: mock_db)
    monkeypatch.setattr("app.channel_consensus_routes.get_latest_extraction_time", mock_none)

    resp = client.get(f"/api/v1/channel-consensus?channel_ids={ch1},{ch2}&mode=per_channel&videos_per_channel=3")
    assert resp.status_code == 200
    data = resp.json()
    # 3 from ch1 + 2 from ch2 = 5 videos in scope
    assert data["meta"]["videos_in_scope"] == 5


def test_api_window_boundary(monkeypatch):
    """F.2 (c): window mode respects days boundary (video exactly at cutoff included, 1s before excluded)."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    cutoff = now - timedelta(days=30)
    exact_cutoff_iso = cutoff.isoformat()
    one_sec_before_iso = (cutoff - timedelta(seconds=1)).isoformat()

    ch1 = str(uuid.uuid4())
    mock_db = MockSupabaseClient(
        channels=[{"channel_id": ch1, "channel_name": "Channel 1", "trust_weight": 1.0, "channel_thumbnail_url": None}],
        videos=[
            {"video_id": "v_exact", "channel_id": ch1, "youtube_video_id": "yt_exact", "published_at": exact_cutoff_iso, "title": "Exact"},
            {"video_id": "v_before", "channel_id": ch1, "youtube_video_id": "yt_before", "published_at": one_sec_before_iso, "title": "Before"},
        ],
        recs=[],
    )

    async def mock_none():
        return None

    monkeypatch.setattr("app.channel_consensus_routes._get_client", lambda: mock_db)
    monkeypatch.setattr("app.database._get_client", lambda: mock_db)
    monkeypatch.setattr("app.channel_consensus_routes.get_latest_extraction_time", mock_none)

    # Call calculate_channel_consensus with pinned now
    import asyncio
    res = asyncio.run(calculate_channel_consensus([ch1], mode="window", days=30, now=now, client=mock_db))
    assert res.meta.videos_in_scope == 1


def test_api_validation_and_unknown_channel(monkeypatch):
    """F.2 (d): channel_ids garbage -> 422; unknown id -> 200 with unknown_channel_ids populated and channels_without_data NOT containing it."""
    # 1. Garbage channel_ids -> 422
    resp_bad = client.get("/api/v1/channel-consensus?channel_ids=not-a-uuid,garbage")
    assert resp_bad.status_code == 422

    # 2. Unknown UUID
    known_id = str(uuid.uuid4())
    unknown_id = str(uuid.uuid4())

    mock_db = MockSupabaseClient(
        channels=[
            {"channel_id": known_id, "channel_name": "Known Channel", "trust_weight": 1.0, "channel_thumbnail_url": None}
        ],
        videos=[],
        recs=[],
    )

    async def mock_none():
        return None

    monkeypatch.setattr("app.channel_consensus_routes._get_client", lambda: mock_db)
    monkeypatch.setattr("app.database._get_client", lambda: mock_db)
    monkeypatch.setattr("app.channel_consensus_routes.get_latest_extraction_time", mock_none)

    resp_unk = client.get(f"/api/v1/channel-consensus?channel_ids={known_id},{unknown_id}")
    assert resp_unk.status_code == 200
    data = resp_unk.json()
    assert unknown_id in data["meta"]["unknown_channel_ids"]
    # channels_without_data should contain known_id (since it has 0 videos), but NOT unknown_id
    without_data_ids = [c["channel_id"] for c in data["meta"]["channels_without_data"]]
    assert known_id in without_data_ids
    assert unknown_id not in without_data_ids


def test_api_etag_and_304(monkeypatch):
    """F.2 (e): second identical request serves cache (ETag / If-None-Match -> 304)."""
    now = datetime(2026, 11, 2, 12, 0, 0, tzinfo=timezone.utc)
    ch1 = str(uuid.uuid4())
    ch2 = str(uuid.uuid4())

    mock_db = MockSupabaseClient(
        channels=[
            {"channel_id": ch1, "channel_name": "Channel 1", "trust_weight": 1.0, "channel_thumbnail_url": None},
            {"channel_id": ch2, "channel_name": "Channel 2", "trust_weight": 1.0, "channel_thumbnail_url": None},
        ],
        videos=[
            {"video_id": "v1", "channel_id": ch1, "youtube_video_id": "yt1", "published_at": now.isoformat(), "title": "Vid 1"},
        ],
        recs=[],
    )

    monkeypatch.setattr("app.channel_consensus_routes._get_client", lambda: mock_db)
    monkeypatch.setattr("app.database._get_client", lambda: mock_db)

    # First request
    resp1 = client.get(f"/api/v1/channel-consensus?channel_ids={ch1},{ch2}")
    assert resp1.status_code == 200
    etag = resp1.headers.get("ETag")
    assert etag is not None

    # Check that cache was stored
    cache_key = _canonical_cache_key([ch1, ch2], "window", 30, 5, 2, "videos", 20)
    assert cache_key in mock_db.api_cache

    # Second request with If-None-Match matching ETag -> 304
    async def mock_extract():
        return (now - timedelta(hours=1)).isoformat()

    monkeypatch.setattr("app.channel_consensus_routes.get_latest_extraction_time", mock_extract)
    resp2 = client.get(
        f"/api/v1/channel-consensus?channel_ids={ch1},{ch2}",
        headers={"if-none-match": etag},
    )
    assert resp2.status_code == 304
