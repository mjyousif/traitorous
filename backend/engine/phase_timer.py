"""
Rules of the multiplayer phase clock (GitHub issues #41 and #393).

A match's pace (`TimerSettings.mode`, issue #436) decides how a phase is timed. In a live game a
Movement phase opens with a vote on its length, and Retreats and Adjustments run their own fixed
lengths. A long game has no vote: every phase runs its set number of days, players may ask for
another day or for a pause, and a paused long game gets back the time it had left. The clock never holds a phase back: a phase still resolves as soon as everyone has
finalized. The lengths come from the match's `timer_settings`, which the host may change, and the
host may also pause, resume, retime or stop the clock (the `host_*` functions below).

These functions only change a game's `timer` and never wait or touch the network, so the routers
own saving, broadcasting and resolving. Expiry is driven by the requests clients already make
rather than a background task, because Cloud Run scales to zero and only gives a service CPU
during a request.
"""

import math
from collections import Counter

from domain.board import PowerId
from domain.game_state import (
    PAUSE_CHOICE,
    ClockMode,
    GameState,
    PhaseTimer,
    TimerChoice,
    TimerSettings,
    TimerStage,
)
from engine.game_over import is_game_over

# A new match's lengths, before the host changes any (TimerSettings holds the real ones).
VOTE_WINDOW_SECONDS = TimerSettings().vote_window_seconds


def _length(choice: TimerChoice) -> float:
    """How long a choice runs. A pause is the longest of all."""
    return math.inf if choice == PAUSE_CHOICE else int(choice)


def vote_choices(timer: PhaseTimer) -> list[TimerChoice]:
    """What a vote offers, shortest first and the pause last."""
    return [str(m) for m in sorted(timer.vote_minutes)] + [PAUSE_CHOICE]


def tally_votes(votes: dict[PowerId, TimerChoice]) -> TimerChoice:
    """Most votes wins and a tie goes to the longer option. Nobody voting pauses the game."""
    if not votes:
        return PAUSE_CHOICE
    counts = Counter(votes.values())
    return max(counts, key=lambda choice: (counts[choice], _length(choice)))


def open_vote(players: list[PowerId], now: float, settings: TimerSettings) -> PhaseTimer:
    return PhaseTimer(
        stage=TimerStage.VOTING,
        deadline=now + settings.vote_window_seconds,
        players=players,
        vote_minutes=list(settings.vote_minutes),
    )


def phase_minutes(game: GameState) -> int | None:
    """The set length of the phase being played, or None when a vote decides it."""
    settings = game.timer_settings
    if game.phase == "Retreats":
        return settings.retreat_minutes
    if game.phase == "Adjustments":
        return settings.adjustment_minutes
    return settings.movement_minutes if settings.mode == ClockMode.LONG else None


def _running(
    players: list[PowerId], now: float, settings: TimerSettings, seconds: float
) -> PhaseTimer:
    return PhaseTimer(
        stage=TimerStage.RUNNING,
        deadline=now + seconds,
        minutes=max(1, math.ceil(seconds / 60)),
        players=players,
        vote_minutes=list(settings.vote_minutes),
    )


def start_phase_clock(game: GameState, players: list[PowerId], now: float) -> None:
    """Set the clock for the phase the game has just entered. `off` only matters at the start:
    a clock the host starts later in such a game runs as a live one."""
    settings = game.timer_settings
    minutes = phase_minutes(game)
    if is_game_over(game) or not players:
        game.timer = None
    elif minutes is None:
        game.timer = open_vote(players, now, settings)
    else:
        game.timer = _running(players, now, settings, minutes * 60)


def resume_clock(game: GameState, players: list[PowerId], now: float) -> None:
    """End a pause. A long game gets back the time its phase had left; a live game, or a pause
    with no time on record, starts the phase over (a live Movement phase with a new vote)."""
    timer = game.timer
    left = timer.seconds_left if timer else None
    if game.timer_settings.mode == ClockMode.LONG and left and not is_game_over(game) and players:
        game.timer = _running(players, now, game.timer_settings, left)
    else:
        start_phase_clock(game, players, now)


def _pause(timer: PhaseTimer, now: float) -> None:
    """Stop a clock, keeping the time it had left."""
    if timer.stage == TimerStage.RUNNING and timer.deadline is not None:
        timer.seconds_left = max(0.0, timer.deadline - now)
    timer.stage = TimerStage.PAUSED
    timer.deadline = None
    timer.minutes = None


def close_vote(timer: PhaseTimer, now: float) -> None:
    """End the vote, which starts the clock or pauses the game."""
    choice = tally_votes(timer.votes)
    if choice == PAUSE_CHOICE:
        timer.stage = TimerStage.PAUSED
        timer.deadline = None
        timer.minutes = None
    else:
        timer.stage = TimerStage.RUNNING
        timer.minutes = int(choice)
        timer.deadline = now + timer.minutes * 60


def settle_timer(game: GameState, players: list[PowerId], now: float) -> None:
    """
    Apply whatever the current players have now agreed.

    Runs after every vote, click and change of players, so that someone leaving can complete a
    vote, a ready-up or an extension the others were waiting on them for. A host pause is left
    alone: only the host lifts it.
    """
    timer = game.timer
    if timer is None:
        return
    offered = set(vote_choices(timer))
    timer.players = players
    timer.votes = {
        power: choice
        for power, choice in timer.votes.items()
        if power in players and choice in offered
    }
    timer.extend_requests = [power for power in timer.extend_requests if power in players]
    timer.pause_requests = [power for power in timer.pause_requests if power in players]
    timer.ready_powers = [power for power in timer.ready_powers if power in players]

    if timer.stage == TimerStage.VOTING:
        if all(power in timer.votes for power in players):
            close_vote(timer, now)
    elif timer.stage == TimerStage.PAUSED:
        if not timer.host_paused and all(power in timer.ready_powers for power in players):
            resume_clock(game, players, now)
    elif len(timer.pause_requests) >= timer.extensions_needed:
        _pause(timer, now)
        _clear_requests(timer)
    elif len(timer.extend_requests) >= timer.extensions_needed:
        # A request can land just after the deadline, before anything has noticed it passed.
        extra = game.timer_settings.extend_minutes * 60
        timer.deadline = max(timer.deadline or now, now) + extra
        timer.extend_requests = []


def has_expired(timer: PhaseTimer | None, now: float) -> bool:
    return bool(timer and timer.deadline is not None and now >= timer.deadline)


def _clear_requests(timer: PhaseTimer) -> None:
    timer.votes = {}
    timer.extend_requests = []
    timer.pause_requests = []
    timer.ready_powers = []


def host_pause(timer: PhaseTimer, now: float) -> None:
    """Stop the clock until the host resumes it. Players cannot ready up out of it."""
    _pause(timer, now)
    timer.host_paused = True
    _clear_requests(timer)


def host_resume(game: GameState, players: list[PowerId], now: float) -> None:
    """Lift any pause as the players' ready-up would: a long game gets its time back, a live
    game starts the phase over."""
    resume_clock(game, players, now)


def host_set_deadline(timer: PhaseTimer, deadline: float, now: float) -> None:
    """
    Run the clock to `deadline`, whatever it was doing. This ends a vote (with no winner), lifts
    a pause and drops any ready-ups, votes and extension requests that no longer apply.
    """
    if not math.isfinite(deadline) or not math.isfinite(now):
        raise ValueError("Clock deadline must be finite.")
    timer.stage = TimerStage.RUNNING
    timer.deadline = deadline
    timer.minutes = max(1, math.ceil((deadline - now) / 60))
    timer.host_paused = False
    timer.seconds_left = None
    _clear_requests(timer)
