"""The rules a host picks for a match on the new game page (issue #292).

`GameRules` holds every option that changes how a match plays. The host picks them when creating
the game and nothing changes them afterwards, so they live on `GameState.rules` (and in a copy on
the lobby summary) for the whole game.

Each field's default is how games played before that option existed. A saved game or a stored
row that predates a field therefore loads as the game it always was, with no migration. A new
option keeps to this: add the field with that default, check it in `services/game_setup.py`,
enforce it where it applies, and give it an entry in the frontend's `gameOptions` registry.
"""

from collections.abc import Iterable
from enum import Enum

from domain.board import PowerId
from pydantic import BaseModel, ConfigDict, Field


class PressRule(str, Enum):
    """Which press players may send while the match is in play."""

    FULL = "full"  # The public box and private threads
    PUBLIC = "public"  # The public box only
    NONE = "none"  # No press at all ("gunboat")
    QUIET = "quiet"  # Full press in Movement, none in Retreats or Adjustments


class StartUnlock(str, Enum):
    """When the host's Start button in the waiting room unlocks. Only the host ever starts a game."""

    TWO_PLAYERS = "two_players"  # Any time two or more players are seated
    FULL = "full"  # Once every country has a player


class Assignment(str, Enum):
    """How players get their countries."""

    CHOOSE = "choose"  # Each player claims a country
    RANDOM = "random"  # Players sign up to a pool; the countries are drawn at Start (issue #318)


class StartingForces(str, Enum):
    """Which units each country starts with (issue #293)."""

    STANDARD = "standard"  # The map's usual starting units
    CHOOSE = "choose"  # Each player picks an army or fleet per home center in a Setup turn


class GameRules(BaseModel):
    # A field a later version drops is ignored when an old save is read back.
    model_config = ConfigDict(extra="ignore")

    press: PressRule = PressRule.FULL
    # Games from before the waiting room never had one, so this only matters to a new game.
    start_unlock: StartUnlock = StartUnlock.TWO_PLAYERS

    # Countries left out of the match (issue #551): they start with no units, their home
    # centers are neutral, and nobody may take their seat. Empty plays every country.
    inactive_powers: list[PowerId] = Field(default_factory=list)

    # How players get their countries. A random draw needs every country in play to have a
    # player before the host can start, so `start_unlock` is always `full` with it.
    assignment: Assignment = Assignment.CHOOSE

    # Starting forces (issue #293). With `choose` the board starts empty in a Setup turn (a Winter
    # Adjustments the year before the map's start), where every player secretly builds an army or
    # fleet in each home center, or waives it. A center left unpicked gets the map's usual unit.
    starting_forces: StartingForces = StartingForces.STANDARD

    # The last year played, or None to play until someone wins. The game ends once that year's Fall
    # turn and any retreats have resolved: the most centers win, and a tie is a shared draw
    # (`engine/end_year.py`).
    end_year: int | None = None

    def powers_in_play(self, powers: Iterable[PowerId]) -> list[PowerId]:
        """The map's powers this match is played with, in the map's order."""
        left_out = set(self.inactive_powers)
        return [p for p in powers if p not in left_out]

    def draws_countries(self) -> bool:
        return self.assignment == Assignment.RANDOM

    def chooses_starting_forces(self) -> bool:
        return self.starting_forces == StartingForces.CHOOSE

    def private_press_allowed(self) -> bool:
        return self.press in (PressRule.FULL, PressRule.QUIET)

    def any_press_allowed(self) -> bool:
        return self.press != PressRule.NONE

    def press_paused_in(self, phase: str) -> bool:
        """Whether quiet phases stop press in `phase`: they do in all but the order turns."""
        return self.press == PressRule.QUIET and phase != "Movement"
