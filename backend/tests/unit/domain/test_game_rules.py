"""`GameRules`: every option defaults to how games played before it existed, so a game saved
before an option was added loads as the game it always was."""

import pytest
from domain.game_rules import GameRules, PressRule, StartUnlock
from domain.game_state import GameState, MultiplayerGameSummary
from domain.requests import CreateGameRequest
from pydantic import ValidationError
from scenarios.presets import build_scenario


def test_every_option_has_a_default():
    """A field without a default would make every older save and request unreadable."""
    missing = [name for name, field in GameRules.model_fields.items() if field.is_required()]
    assert not missing, f"GameRules fields need a backwards-compatible default: {missing}"


def test_the_defaults_are_a_classic_game():
    rules = GameRules()
    assert rules.press == PressRule.FULL
    assert rules.start_unlock == StartUnlock.TWO_PLAYERS
    assert rules.private_press_allowed()
    assert rules.any_press_allowed()
    assert rules.end_year is None


def test_a_saved_game_without_rules_loads_as_a_classic_game():
    saved = build_scenario("standard_1901", "FRANCE", "old_save").model_dump(mode="json")
    del saved["rules"]

    loaded = GameState.model_validate(saved)

    assert loaded.rules == GameRules()


def test_a_summary_without_rules_loads_as_a_classic_game():
    summary = MultiplayerGameSummary(game_id="old", name="Old", created_at="2026-01-01T00:00:00Z")
    raw = summary.model_dump(mode="json")
    del raw["rules"]

    assert MultiplayerGameSummary.model_validate(raw).rules == GameRules()


def test_an_option_a_later_version_dropped_is_ignored():
    assert GameRules.model_validate({"press": "public", "retired_option": True}) == GameRules(
        press=PressRule.PUBLIC
    )


def test_an_unknown_press_rule_is_refused():
    with pytest.raises(ValidationError):
        GameRules.model_validate({"press": "whispers"})


@pytest.mark.parametrize(
    ("press", "private", "any_press"),
    [("full", True, True), ("public", False, True), ("none", False, False), ("quiet", True, True)],
)
def test_press_rule_helpers(press, private, any_press):
    rules = GameRules(press=press)
    assert rules.private_press_allowed() is private
    assert rules.any_press_allowed() is any_press


def test_only_quiet_phases_pause_press_and_only_outside_order_turns():
    quiet = GameRules(press="quiet")
    assert not quiet.press_paused_in("Movement")
    assert quiet.press_paused_in("Retreats")
    assert quiet.press_paused_in("Adjustments")
    for press in ("full", "public", "none"):
        assert not GameRules(press=press).press_paused_in("Retreats")


def test_a_create_request_without_rules_is_a_classic_game():
    req = CreateGameRequest(name="x", creator_power="FRANCE")
    assert req.rules == GameRules()


def test_a_create_request_refuses_an_overlong_name_or_passcode():
    with pytest.raises(ValidationError):
        CreateGameRequest(name="x" * 81, creator_power="FRANCE")
    with pytest.raises(ValidationError):
        CreateGameRequest(name="x", creator_power="FRANCE", passcode="p" * 65)
