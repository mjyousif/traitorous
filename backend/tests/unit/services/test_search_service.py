"""Unit tests for pure search ranking, privacy filtering, and mutual game counting."""

from domain.board import PowerId
from domain.game_state import GameParticipant, MultiplayerGameSummary
from domain.ids import DEFAULT_GAME_ID
from services.search_service import search_games, search_maps, search_users
from storage.profiles import ProfileRecord


def _summary(
    gid: str,
    name: str,
    *,
    status: str = "waiting",
    is_private: bool = False,
    has_passcode: bool = False,
    is_sandbox: bool = False,
    is_draft: bool = False,
    creator_id: str = "u_host",
    participants: dict[str, str] | None = None,
    last_moved_at: str | None = None,
    created_at: str = "2026-11-01T00:00:00Z",
    winner: PowerId | None = None,
) -> MultiplayerGameSummary:
    parts = {
        pwr: GameParticipant(
            user_id=uid,
            display_name=f"Name_{uid}",
            power=pwr,
            joined_at=created_at,
        )
        for pwr, uid in (participants or {}).items()
    }
    return MultiplayerGameSummary(
        game_id=gid,
        name=name,
        status=status,
        winner=winner,
        creator_id=creator_id,
        created_at=created_at,
        last_moved_at=last_moved_at,
        participants=parts,
        is_private=is_private,
        has_passcode=has_passcode,
        is_sandbox=is_sandbox,
        is_draft=is_draft,
    )


def test_search_games_ranks_prefix_ahead_of_substring_and_trigram():
    summaries = {
        DEFAULT_GAME_ID: _summary(DEFAULT_GAME_ID, "Vienna Default"),
        "mp_sub": _summary("mp_sub", "Battle of Vienna"),
        "mp_pref": _summary("mp_pref", "Vienna Congress"),
        "mp_exact": _summary("mp_exact", "Vienna"),
        "mp_typo": _summary("mp_typo", "Viena Summit"),
        "sbx_1": _summary("sbx_1", "Vienna Sandbox", is_sandbox=True),
        "draft_1": _summary("draft_1", "Vienna Draft", is_draft=True),
    }

    hits = search_games("vienna", summaries, limit=10)
    ids = [h.game_id for h in hits]
    assert ids == ["mp_exact", "mp_pref", "mp_sub", "mp_typo"]
    assert DEFAULT_GAME_ID not in ids
    assert "sbx_1" not in ids
    assert "draft_1" not in ids


def test_search_games_private_visibility_and_exact_invite_code():
    summaries = {
        "mp_priv1": _summary(
            "mp_priv1",
            "Secret Cabal",
            is_private=True,
            has_passcode=True,
            creator_id="u_alice",
            participants={"FRANCE": "u_alice", "GERMANY": "u_bob"},
        ),
        "mp_pub1": _summary(
            "mp_pub1",
            "Secret Public Arena",
            creator_id="u_alice",
            participants={"FRANCE": "u_alice"},
        ),
    }

    # Outsider searching by name only sees the public game, never the private one.
    stranger_name_hits = search_games("Secret", summaries, viewer_id="u_carol", limit=10)
    assert [h.game_id for h in stranger_name_hits] == ["mp_pub1"]

    # Outsider entering partial invite code still does not see the private game.
    assert search_games("mp_priv", summaries, viewer_id="u_carol", limit=10) == []

    # Outsider entering the exact invite code finds the private game.
    code_hits = search_games("mp_priv1", summaries, viewer_id="u_carol", limit=10)
    assert [h.game_id for h in code_hits] == ["mp_priv1"]
    assert code_hits[0].action == "join"
    assert code_hits[0].has_passcode is True

    # Participant Bob finds the private game by name and gets action="open".
    bob_hits = search_games("Cabal", summaries, viewer_id="u_bob", limit=10)
    assert [h.game_id for h in bob_hits] == ["mp_priv1"]
    assert bob_hits[0].action == "open"
    assert bob_hits[0].my_power == "GERMANY"


def test_search_games_action_reflects_open_vs_spectate():
    all_seven = {
        p: f"u_{p}"
        for p in ("AUSTRIA", "ENGLAND", "FRANCE", "GERMANY", "ITALY", "RUSSIA", "TURKEY")
    }
    summaries = {
        "mp_full": _summary("mp_full", "Full Table", status="active", participants=all_seven),
        "mp_done": _summary(
            "mp_done",
            "Full Finished",
            status="completed",
            winner="FRANCE",
            participants={"FRANCE": "u_1"},
        ),
        "mp_open": _summary(
            "mp_open", "Full Open", status="waiting", participants={"FRANCE": "u_1"}
        ),
    }

    hits = {h.game_id: h for h in search_games("Full", summaries, viewer_id="u_other", limit=10)}
    assert hits["mp_full"].action == "spectate"
    assert hits["mp_done"].action == "spectate"
    assert hits["mp_open"].action == "join"


def test_search_users_annotates_shared_games_and_disambiguates_duplicate_names():
    known = {
        "u_alice": ProfileRecord(user_id="u_alice", display_name="Talleyrand"),
        "u_bob": ProfileRecord(user_id="u_bob", display_name="Talley"),
        "u_dup1": ProfileRecord(user_id="u_dup1", display_name="Envoy"),
        "u_dup2": ProfileRecord(user_id="u_dup2", display_name="Envoy"),
    }
    summaries = {
        "mp_1": _summary(
            "mp_1",
            "G1",
            participants={"FRANCE": "u_alice", "GERMANY": "u_bob"},
        ),
        "mp_2": _summary(
            "mp_2",
            "G2",
            participants={"ITALY": "u_alice", "AUSTRIA": "u_bob"},
        ),
        "sbx_1": _summary(
            "sbx_1",
            "Sandbox",
            is_sandbox=True,
            participants={"FRANCE": "u_alice", "GERMANY": "u_bob"},
        ),
    }

    hits = search_users("talley", known, summaries, viewer_id="u_alice", limit=10)
    assert [h.display_name for h in hits] == ["Talley", "Talleyrand"]
    assert hits[0].shared_games_count == 2
    assert hits[0].is_self is False
    assert hits[1].is_self is True
    assert hits[1].shared_games_count == 0
    assert hits[1].username == "Talleyrand"

    dup_hits = search_users("Envoy", known, summaries, viewer_id="u_alice", limit=10)
    assert {h.username for h in dup_hits} == {"u_dup1", "u_dup2"}


def test_search_maps_extensible_hook_returns_empty_list():
    assert search_maps("europe") == []
