"""Writing in-app notices when a turn resolves (#683), next to the turn emails (#494).

`services.turn_service.execute_adjudication` calls `record_turn_notices` once its resolution loop
is done, inside the game's lock and before it emails; `api.draws.accept_draw` calls it under the
same lock when a draw concludes. It never raises: a notice that cannot be written is logged and
the turn stands.

Unlike emails, notices are written for every pace (live, long and untimed matches) and whatever
the player's email setting. The match's older `orders_due` notices are retired at the same time,
so each match shows at most one, and the accounts told are pinged on their open game sockets so
their bell updates without a reload.
"""

import logging

from domain.game_state import GameState
from domain.notifications import NotificationKind
from engine.order_utils import turn_label
from services.notifications.common import (
    build_turn_snapshot,
    is_notifiable_match,
    turn_recipients,
)
from storage.notification_feed import NoticeDraft, holds_notices, mark_read, record_notices
from ws.connection_manager import manager

logger = logging.getLogger("diplomacy.notifications")

MAX_GAME_NAME = 80


def notices_turns(game: GameState) -> bool:
    """Whether a resolution in this match writes notices at all: a real match, at any pace."""
    return is_notifiable_match(game)


def build_drafts(game: GameState) -> tuple[NotificationKind, list[NoticeDraft]]:
    """The kind of notice this board calls for and one draft per account to tell.

    A draft says only what a turn email may say: the match's name, the reader's own power, the
    deadline and the winner.
    """
    snap = build_turn_snapshot(game)
    base: dict[str, object] = {"game_name": (snap.summary.name or "")[:MAX_GAME_NAME]}
    if snap.game_over:
        if snap.winner_name:
            base["winner_name"] = snap.winner_name
        else:
            base["winner_name"] = None
            if snap.draw_powers:
                base["draw_powers"] = list(snap.draw_powers)
        if snap.end_year is not None:
            base["end_year"] = snap.end_year
    else:
        base["deadline"] = snap.deadline
    drafts = [
        NoticeDraft(uid, {**base, "power_name": snap.topology.power_name(power)})
        for uid, power in sorted(turn_recipients(game, holds_notices).items())
    ]
    return (NotificationKind.GAME_OVER if snap.game_over else NotificationKind.ORDERS_DUE), drafts


async def record_turn_notices(game: GameState, resolved: str) -> set[str]:
    """Write this resolution's notices and ping their readers; returns newly inserted user ids.

    `resolved` is the turn that started the resolution. An `orders_due` notice is about the
    phase now open; a `game_over` notice about the turn that ended the match. Channels such as
    email fan out only to the returned accounts, so a retried resolution sends nothing twice.
    """
    try:
        if not notices_turns(game):
            return set()
        kind, drafts = build_drafts(game)
        turn = resolved if kind == NotificationKind.GAME_OVER else turn_label(game)
        written = await record_notices(game.game_id, kind, turn, drafts)
        if written is None:
            logger.warning("Notices for %s were not written; the turn stands.", game.game_id)
            return set()
        await manager.notify_accounts(written)
        return written
    except Exception:
        logger.exception("Notices for %s failed; the turn stands.", game.game_id)
        return set()


async def clear_orders_due(game_id: str, user_id: str | None) -> None:
    """The player finalized their orders: their match's `orders_due` notice is done with.

    Best effort and never raises: an unread notice left behind is retired by the next turn.
    """
    if not user_id or not holds_notices(user_id):
        return
    try:
        if await mark_read(user_id, game_code=game_id, kind=NotificationKind.ORDERS_DUE):
            await manager.notify_accounts([user_id])
    except Exception:
        logger.exception("Clearing a notice for %s failed.", game_id)
