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
from collections.abc import Collection

from domain.game_state import ClockMode, GameState
from engine.order_utils import turn_label
from services.notifications.common import (
    build_turn_snapshot,
    is_notifiable_match,
)
from services.notifications.common import turn_recipients as turn_recipients
from services.notifications.resend import EmailConfig, email_config, send_batch
from services.notifications.turn_email import TurnEmail, build_message
from storage.notifications import load_confirmed_email, load_email_settings

logger = logging.getLogger("diplomacy.notifications")


def emails_turns(game: GameState) -> bool:
    """Whether a resolution in this match is emailed at all (before anyone's own setting)."""
    return is_notifiable_match(game) and game.timer_settings.mode == ClockMode.LONG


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

    snap = build_turn_snapshot(game)
    game_link = f"{config.app_url}/game/{game.game_id}"
    messages = []
    for uid, address in zip(order, addresses, strict=True):
        if not address:
            continue
        email = TurnEmail(
            game_name=snap.summary.name or "Your match",
            resolved=resolved,
            power_name=snap.topology.power_name(recipients[uid]),
            game_link=game_link,
            unsubscribe_link=(
                f"{config.app_url}/api/notifications/unsubscribe/{settings[uid].unsubscribe_token}"
            ),
            next_turn=None if snap.game_over else turn_label(game),
            deadline=None if snap.game_over else snap.deadline,
            winner_name=snap.winner_name,
            is_draw=snap.is_draw,
            draw_powers=snap.draw_powers,
            end_year=snap.end_year,
            timezone=settings[uid].timezone,
        )
        messages.append(build_message(email, config.sender, address))
    if not messages:
        return 0
    prefix = "draw" if snap.is_draw else "adj"
    key = f"{prefix}-{game.game_id}-{resolved.replace(' ', '-')}"
    return await send_batch(config, messages, key)
