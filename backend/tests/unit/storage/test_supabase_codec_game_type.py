"""`game_type` on a saved row decides what the nightly draft reaper (#437) may delete."""

from domain.game_state import MultiplayerGameSummary
from storage.supabase_codec import game_type_from_summary


def _summary(**flags) -> MultiplayerGameSummary:
    return MultiplayerGameSummary(game_id="g", name="G", created_at="2026-12-07T00:00:00Z", **flags)


def test_only_an_unsaved_draft_sandbox_is_a_draft():
    assert game_type_from_summary(_summary(is_sandbox=True, is_draft=True)) == "DRAFT"
    # A draft the player saves becomes SANDBOX on its next save, so the reaper never takes it.
    assert game_type_from_summary(_summary(is_sandbox=True, is_draft=False)) == "SANDBOX"
    assert game_type_from_summary(_summary(is_private=True)) == "PRIVATE"
    assert game_type_from_summary(_summary()) == "PUBLIC"
