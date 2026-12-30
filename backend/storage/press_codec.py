"""DB row decoding and thread identity helpers for normalized press persistence."""

from typing import Any

from domain.board import PowerId, validate_power_id
from domain.orders import Order
from domain.press import PressEventKind, PressMessage


def thread_identity(
    sender: PowerId | None, recipients: list[PowerId]
) -> tuple[str, str, list[PowerId]]:
    """Return `(thread_key, thread_type, sorted_members)` for a press message."""
    distinct_recips = sorted({p for p in recipients if p != sender})
    if not distinct_recips:
        return ("public", "public", [])
    members = sorted({*([] if sender is None else [sender]), *distinct_recips})
    # Power ids may contain "_", so their threads are joined with "|" instead.
    separator = "|" if any("_" in p for p in members) else "_"
    thread_key = separator.join(members)
    thread_type = "direct" if len(members) <= 2 else "group"
    return (thread_key, thread_type, members)


def _opt_str(value: Any) -> str | None:
    return str(value) if value else None


def message_from_db_row(row: dict[str, Any]) -> PressMessage:
    """Decode a Supabase `press_messages` row (with joined `press_threads`) into a `PressMessage`."""
    raw_sender = row.get("sender_power")
    sender = validate_power_id(str(raw_sender)) if raw_sender else None
    thread_info = row.get("press_threads") or {}
    thread_type = str(thread_info.get("thread_type") or "public")
    members_raw = thread_info.get("press_thread_members") or []
    if thread_type == "public":
        recipients: list[PowerId] = []
    else:
        recipients = sorted(
            {
                validate_power_id(str(m["power"]))
                for m in members_raw
                if m.get("power") and validate_power_id(str(m["power"])) != sender
            }
        )

    meta = row.get("meta") if isinstance(row.get("meta"), dict) else {}
    raw_orders = meta.get("orders") or []
    orders = [Order.model_validate(o) for o in raw_orders] if isinstance(raw_orders, list) else []
    raw_numbers = meta.get("numbers") or {}
    numbers = (
        {validate_power_id(str(k)): int(v) for k, v in raw_numbers.items()}
        if isinstance(raw_numbers, dict)
        else {}
    )
    public_number = int(meta.get("public_number") or 0)
    raw_draw_powers = meta.get("draw_powers") or []
    draw_powers = (
        [validate_power_id(str(p)) for p in raw_draw_powers]
        if isinstance(raw_draw_powers, list)
        else []
    )
    raw_event_kind = meta.get("event_kind")
    event_kind: PressEventKind | None = None
    if isinstance(raw_event_kind, str):
        try:
            event_kind = PressEventKind(raw_event_kind)
        except ValueError:
            event_kind = None
    raw_event_data = meta.get("event_data")
    event_data = dict(raw_event_data) if isinstance(raw_event_data, dict) else {}

    return PressMessage(
        id=str(row["id"]),
        seq=int(row["seq"]),
        numbers=numbers,
        public_number=public_number,
        sender=sender,
        anonymous=bool(row.get("is_anonymous", False)),
        recipients=recipients,
        body=str(row.get("body") or ""),
        sent_at=str(row["sent_at"]),
        season=str(row["season"]),
        year=int(row["year"]),
        phase=str(row["phase"]),
        orders=orders,
        reply_to_id=_opt_str(meta.get("reply_to_id")),
        draw_powers=draw_powers,
        draw_action=_opt_str(meta.get("draw_action")),
        suggestion_action=_opt_str(meta.get("suggestion_action")),
        event_kind=event_kind,
        event_data=event_data,
        waiting_room=bool(meta.get("waiting_room", False)),
        seat_since=_opt_str(meta.get("seat_since")),
    )
