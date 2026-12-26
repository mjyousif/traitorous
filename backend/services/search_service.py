"""Pure global search ranking and privacy filtering for Games, Users, and extensible Maps."""

from collections import defaultdict
from collections.abc import Mapping
from datetime import UTC, datetime

from domain.game_state import MultiplayerGameSummary
from domain.search import SearchGameHit, SearchMapHit, SearchUserHit
from engine.topology.registry import find_topology
from security.secrecy import user_has_active_host_ban
from storage.lobby import open_powers
from storage.profiles import ProfileRecord, resolve_username_slug


def _trigrams(text: str) -> set[str]:
    padded = f"  {text} "
    return {padded[i : i + 3] for i in range(len(padded) - 2)}


def _trigram_similarity(a: str, b: str) -> float:
    ta = _trigrams(a)
    tb = _trigrams(b)
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / len(ta | tb)


def _fuzzy_rank(query_lower: str, candidate_lower: str) -> int | None:
    """Rank matches: 0=exact, 1=prefix, 2=substring, 3=trigram similarity >= 0.25."""
    if not query_lower or not candidate_lower:
        return None
    if candidate_lower == query_lower:
        return 0
    if candidate_lower.startswith(query_lower):
        return 1
    if query_lower in candidate_lower:
        return 2
    if len(query_lower) >= 3 and _trigram_similarity(query_lower, candidate_lower) >= 0.25:
        return 3
    return None


def _when_ts(stamp: str | None) -> float:
    if not stamp:
        return 0.0
    try:
        parsed = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=UTC)
        return parsed.timestamp()
    except ValueError:
        return 0.0


def search_games(
    query: str,
    summaries: Mapping[str, MultiplayerGameSummary],
    *,
    viewer_id: str | None = None,
    limit: int = 5,
) -> list[SearchGameHit]:
    """Search games with strict privacy rules for private/unlisted matches."""
    q_clean = query.strip()
    if not q_clean:
        return []
    q_lower = q_clean.lower()

    scored: list[tuple[tuple[int, int, float, float, str], SearchGameHit]] = []
    for summary in summaries.values():
        if summary.is_sandbox or summary.is_draft:
            continue
        if (summary.is_private or summary.has_passcode) and user_has_active_host_ban(
            summary, viewer_id
        ):
            continue

        my_part = next(
            (p for p in summary.participants.values() if viewer_id and p.user_id == viewer_id),
            None,
        )
        is_participant = my_part is not None
        is_host = bool(viewer_id and summary.creator_id == viewer_id)
        exact_code = q_lower == summary.game_id.lower()

        if summary.is_private and not (is_participant or is_host or exact_code):
            continue

        if summary.is_private and not (is_participant or is_host):
            # Non-participants can only find a private match via exact invite code.
            rank: int | None = 0 if exact_code else None
        else:
            rank = 0 if exact_code else _fuzzy_rank(q_lower, summary.name.lower())

        if rank is None:
            continue

        topo = find_topology(summary.map_id)
        if topo is None:
            continue

        redact = summary.has_passcode and not (is_participant or is_host)
        open_seats = open_powers(summary)
        action = (
            ("spectate" if summary.status == "completed" else "join")
            if redact
            else (
                "open"
                if is_participant
                else (
                    "join" if summary.status != "completed" and len(open_seats) > 0 else "spectate"
                )
            )
        )
        hit = SearchGameHit(
            game_id=summary.game_id,
            name="Private campaign" if redact else summary.name,
            map_id=summary.map_id,
            map_name=topo.manifest.name,
            status=summary.status,
            season="Spring" if redact else summary.season,
            year=1901 if redact else summary.year,
            phase="Movement" if redact else summary.phase,
            player_count=0 if redact else len(summary.participants),
            max_players=len(summary.rules.powers_in_play(topo.powers)),
            is_private=summary.is_private,
            has_passcode=summary.has_passcode,
            is_participant=is_participant,
            my_power=my_part.power if my_part else None,
            open_powers=[] if redact else open_seats,
            action=action,
            winner=None if redact else summary.winner,
        )
        sort_key = (
            rank,
            0 if is_participant else 1,
            -_when_ts(summary.last_moved_at or summary.created_at),
            -_when_ts(summary.created_at),
            ("Private campaign" if redact else summary.name).lower(),
        )
        scored.append((sort_key, hit))

    scored.sort(key=lambda item: item[0])
    return [hit for _, hit in scored[:limit]]


def search_users(
    query: str,
    known_users: Mapping[str, ProfileRecord],
    summaries: Mapping[str, MultiplayerGameSummary],
    *,
    viewer_id: str | None = None,
    limit: int = 5,
) -> list[SearchUserHit]:
    """Search users by display name or slug, annotating `shared_games_count` relative to viewer."""
    q_clean = query.strip()
    if not q_clean:
        return []
    q_lower = q_clean.lower()

    shared_counts: dict[str, int] = defaultdict(int)
    if viewer_id:
        for summary in summaries.values():
            if summary.is_sandbox or summary.is_draft:
                continue
            participant_ids = {p.user_id for p in summary.participants.values() if p.user_id}
            if viewer_id in participant_ids:
                for uid in participant_ids:
                    if uid != viewer_id:
                        shared_counts[uid] += 1

    scored: list[tuple[tuple[int, int, int, str], SearchUserHit]] = []
    for rec in known_users.values():
        rank = (
            0 if q_lower == rec.user_id.lower() else _fuzzy_rank(q_lower, rec.display_name.lower())
        )
        if rank is None:
            continue

        is_self = bool(viewer_id and rec.user_id == viewer_id)
        shared = 0 if (not viewer_id or is_self) else shared_counts.get(rec.user_id, 0)
        slug = resolve_username_slug(rec.user_id, rec.display_name, known_users)
        hit = SearchUserHit(
            username=slug,
            display_name=rec.display_name,
            avatar_url=rec.avatar_url,
            shared_games_count=shared,
            is_self=is_self,
        )
        sort_key = (
            rank,
            0 if is_self else 1,
            -shared,
            rec.display_name.lower(),
        )
        scored.append((sort_key, hit))

    scored.sort(key=lambda item: item[0])
    return [hit for _, hit in scored[:limit]]


def search_maps(query: str, *, limit: int = 5) -> list[SearchMapHit]:
    """Extensible hook for future custom map search (returns empty until maps catalog table ships)."""
    del query, limit
    return []
