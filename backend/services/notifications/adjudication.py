"""Emailing a long match's players when a turn resolves (#494).

`services.turn_service.execute_adjudication` calls `notify_turn_resolved` once its resolution
loop is done, so a Movement phase that runs straight through Retreats and Adjustments is one
email. It is awaited before the request returns (Cloud Run gives no CPU afterwards) and it never
raises: an email that cannot be sent is logged and the turn stands.

Who is emailed:
- only multiplayer matches (`mp_`) whose pace is `long`; a live or untimed match never emails;
- signed-in players holding a seat they have not surrendered, whose power must act in the phase
  now open (everyone seated once the resolution ends the match);
- who have not turned turn emails off and have a confirmed address in Supabase Auth.
"""

import asyncio
import logging
from collections.abc import Callable, Collection

from domain.game_state import ClockMode, GameState, TimerStage
from engine.game_over import is_game_over
from engine.order_utils import get_required_finalizing_powers, turn_label
from engine.topology.registry import get_topology
from services.notifications.resend import EmailConfig, email_config, send_batch
from services.notifications.turn_email import TurnEmail, build_message
from storage.notifications import load_confirmed_email, load_email_settings
from storage.store import GAME_SUMMARIES
from storage.supabase_codec import is_valid_uuid

logger = logging.getLogger("diplomacy.notifications")


def emails_turns(game: GameState) -> bool:
    """Whether a resolution in this match is emailed at all (before anyone's own setting)."""
    summary = GAME_SUMMARIES.get(game.game_id)
    return bool(
        summary
        and game.game_id.startswith("mp_")
        and not summary.is_sandbox
        and not summary.is_draft
        and summary.status in ("active", "completed")
        and game.timer_settings.mode == ClockMode.LONG
    )


def turn_recipients(
    game: GameState, is_account: Callable[[str], bool] = is_valid_uuid
) -> dict[str, str]:
    """user_id -> power for every signed-in seat this resolution should tell (by email, or in the
    app with `is_account` widened to local demo sign-ins)."""
    summary = GAME_SUMMARIES.get(game.game_id)
    if summary is None:
        return {}
    if is_game_over(game):
        wanted = None  # Everyone still seated hears how it ended
    else:
        wanted = set(get_required_finalizing_powers(game, summary))
    out: dict[str, str] = {}
    for part in summary.participants.values():
        if part.power in game.surrendered_powers:
            continue
        if not is_account(part.user_id):  # A guest has no account to email
            continue
        if wanted is None or part.power in wanted:
            out[part.user_id] = part.power
    return out


async def notify_turn_resolved(
    game: GameState, resolved: str, recipient_ids: Collection[str]
) -> int:
    """Email the newly notified accounts in `recipient_ids`; returns how many Resend accepted.

    `recipient_ids` comes from `record_turn_notices` (`public.notifications`): a retried resolution
    inserts no new rows and therefore sends no second email.
    """
    try:
        config = email_config()
        if config is None or not recipient_ids or not emails_turns(game):
            return 0
        return await _notify(config, game, resolved, set(recipient_ids))
    except Exception:
        logger.exception("Turn emails for %s failed; the turn stands.", game.game_id)
        return 0


async def _notify(config: EmailConfig, game: GameState, resolved: str, inserted: set[str]) -> int:
    recipients = turn_recipients(game)
    eligible = {uid: power for uid, power in recipients.items() if uid in inserted}
    if not eligible:
        return 0
    settings = await load_email_settings(list(eligible))
    if not settings:
        return 0
    order = sorted(uid for uid, s in settings.items() if s.enabled and uid in eligible)
    if not order:
        return 0
    addresses = await asyncio.gather(*(load_confirmed_email(uid) for uid in order))

    summary = GAME_SUMMARIES[game.game_id]
    topo = get_topology(game.map_id)
    game_link = f"{config.app_url}/game/{game.game_id}"
    timer = game.timer
    deadline = timer.deadline if timer and timer.stage == TimerStage.RUNNING else None
    over = is_game_over(game)
    winner = topo.power_name(game.winner) if game.winner else None
    is_draw = not winner and bool(game.draw_powers)
    draw_powers = tuple(topo.power_name(p) for p in game.draw_powers) if is_draw else ()
    messages = []
    for uid, address in zip(order, addresses, strict=True):
        if not address:
            continue
        email = TurnEmail(
            game_name=summary.name or "Your match",
            resolved=resolved,
            power_name=topo.power_name(recipients[uid]),
            game_link=game_link,
            unsubscribe_link=(
                f"{config.app_url}/api/notifications/unsubscribe/{settings[uid].unsubscribe_token}"
            ),
            next_turn=None if over else turn_label(game),
            deadline=None if over else deadline,
            winner_name=winner,
            is_draw=is_draw,
            draw_powers=draw_powers,
            timezone=settings[uid].timezone,
        )
        messages.append(build_message(email, config.sender, address))
    if not messages:
        return 0
    prefix = "draw" if is_draw else "adj"
    key = f"{prefix}-{game.game_id}-{resolved.replace(' ', '-')}"
    return await send_batch(config, messages, key)
