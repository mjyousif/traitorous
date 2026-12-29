"""What a turn email says (#494). Pure: no I/O.

An email names only what every player in the match can already see: the match's name, the turn
that resolved, the reader's own power, the next deadline and (at the end) the winner. Never
orders, press, other players' names or the match's passcode.
"""

import html
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, tzinfo
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

# The one address for everything legal; mirrors LEGAL_CONTACT_EMAIL in the frontend's
# components/legal/LegalContactLink.tsx.
CONTACT_EMAIL = "privacy@traitoro.us"

# What the subject asks for in each phase. Adjustments say "builds" even for a reader who must
# disband: the body names the phase in full.
_DUE_WORD = {"Movement": "orders", "Retreats": "retreats", "Adjustments": "builds"}


def format_power_list(names: Sequence[str]) -> str:
    """Join display names with English prose ('A and B' / 'A, B, and C')."""
    if not names:
        return ""
    if len(names) == 1:
        return names[0]
    if len(names) == 2:
        return f"{names[0]} and {names[1]}"
    return f"{', '.join(names[:-1])}, and {names[-1]}"


@dataclass(frozen=True)
class TurnEmail:
    """One reader's email, before it is addressed."""

    game_name: str
    resolved: str  # The turn that resolved first, e.g. "Spring 1901 Movement"
    power_name: str
    game_link: str
    unsubscribe_link: str
    next_turn: str | None = None  # The phase now waiting on the reader
    deadline: float | None = None  # Unix time that phase's clock ends
    winner_name: str | None = None  # Set when the resolution ended the match
    is_draw: bool = False  # Set when a draw ended the match
    draw_powers: tuple[str, ...] = ()  # Display names of the powers sharing the draw
    end_year: int | None = None  # Set when the match ended because its end year ran out
    timezone: str | None = None  # Reader's chosen IANA timezone; None falls back to UTC


def _resolve_tz(timezone: str | None) -> tzinfo:
    if not timezone:
        return UTC
    try:
        return ZoneInfo(timezone)
    except (ZoneInfoNotFoundError, ValueError):
        return UTC


def format_deadline(deadline: float, timezone: str | None = None) -> str:
    """'Sat 12 Dec, 18:00 UTC' (or the reader's chosen timezone, e.g. 'Sat 12 Dec, 10:00 PST')."""
    moment = datetime.fromtimestamp(deadline, tz=_resolve_tz(timezone))
    zone = moment.tzname() or "UTC"
    return f"{moment:%a} {moment.day} {moment:%b}, {moment:%H:%M} {zone}"


def _due_subject(email: TurnEmail) -> str:
    """'<game>: Fall 1901 orders due Sat 12 Dec' (no day when no clock is running)."""
    turn, _, phase = (email.next_turn or "").rpartition(" ")
    if phase not in _DUE_WORD:  # Not a "<season> <year> <phase>" label: name it whole
        turn, phase = email.next_turn or "", ""
    subject = f"{email.game_name}: {turn} {_DUE_WORD.get(phase, 'orders')} due"
    if email.deadline:
        moment = datetime.fromtimestamp(email.deadline, tz=_resolve_tz(email.timezone))
        subject += f" {moment:%a} {moment.day} {moment:%b}"
    return subject


def _lines(email: TurnEmail) -> tuple[str, list[str], str]:
    """The subject, the body's paragraphs (plain text) and the label of the link to the match."""
    if email.winner_name:
        subject = f"{email.game_name}: {email.winner_name} has won"
        body = [
            f"{email.game_name} reached its end year, {email.end_year}, and {email.winner_name} "
            "has won the game with the most supply centers."
            if email.end_year is not None
            else f"{email.resolved} has resolved in {email.game_name}, and {email.winner_name} has "
            "won the game."
        ]
        return subject, body, "See the final board"
    if email.is_draw:
        subject = f"{email.game_name}: Game ended in a draw"
        shared = f", shared by {format_power_list(email.draw_powers)}" if email.draw_powers else ""
        body = [
            f"{email.game_name} reached its end year, {email.end_year}, and ended in a draw{shared}, "
            "tied for the most supply centers."
            if email.end_year is not None
            else f"The game ended in an agreed draw in {email.game_name} during {email.resolved}{shared}."
        ]
        return subject, body, "See the final board"
    due = f"{email.next_turn} orders for {email.power_name} are due"
    due += f" by {format_deadline(email.deadline, email.timezone)}." if email.deadline else "."
    resolved = f"{email.resolved} has resolved in {email.game_name}."
    return _due_subject(email), [due, resolved], "Open the match"


_FOOTER = "You get these emails because you play in this match on Traitorous."

# The HTML is the 1901 theme's telegram: typed in capitals on a buff telegraph form, on the umber
# desk, with the deadline in a red rubber stamp. Email-safe: tables, inline styles, fonts every
# machine has (no web fonts), and no gradients. text-transform does the capitals, so a client
# that drops it still shows the sentence in normal case.
_TYPED = "font-family:'Courier New',Courier,monospace;text-transform:uppercase;letter-spacing:.02em"
_CELL = "padding:{pad};font-family:Georgia,'Times New Roman',serif"


def _stamp(label: str, ink: str, border: str) -> str:
    return (
        f'<span style="display:inline-block;margin:6px 0 2px;padding:2px 8px;'
        f'border:2px solid {border};color:{ink};font-weight:bold;white-space:nowrap">'
        f"{html.escape(label)}</span>"
    )


def _telegram_body(email: TurnEmail, paragraphs: list[str]) -> str:
    """The typed lines: the due line (deadline stamped in red), then what resolved; or, at the
    end of the match, a green GAME OVER stamp and the outcome."""
    esc = html.escape
    lead = f"padding:18px 22px 6px;{_TYPED};font-size:16px;line-height:1.7;color:#1f140a"
    after = f"padding:6px 22px 8px;{_TYPED};font-size:14px;line-height:1.7;color:#47341d"
    if email.winner_name or email.is_draw:
        stamp = _stamp("Game over", "#275a33", "#3a7547")
        return f'<tr><td style="{lead}">{stamp}<br>{esc(paragraphs[0])}</td></tr>'
    due = f"{email.next_turn} orders for {email.power_name} are due"
    due = (
        f"{esc(due)} by {_stamp(format_deadline(email.deadline, email.timezone), '#861b16', '#a3302a')}."
        if email.deadline
        else f"{esc(due)}."
    )
    resolved = esc(paragraphs[1])
    return f'<tr><td style="{lead}">{due}</td></tr><tr><td style="{after}">{resolved}</td></tr>'


def _telegram(email: TurnEmail, paragraphs: list[str], link_label: str) -> str:
    esc = html.escape
    link = "color:#6a4a10"
    field = "padding:8px 0;border-bottom:1px solid #c9ad6c"
    return (
        # Inbox previews read the top of the message: the due line comes first, unseen.
        '<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">'
        f"{esc(paragraphs[0])}</div>"
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
        'style="background:#2a1d12"><tr><td align="center" style="padding:24px 8px">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
        'style="max-width:560px;background:#efdfae;border:1px solid #8c7142">'
        f'<tr><td style="{_CELL.format(pad="14px 22px 10px")};border-bottom:3px double #8c7142;'
        'font-variant:small-caps;letter-spacing:.2em;font-size:18px;color:#3a2606">'
        "Traitorous Telegraph</td></tr>"
        '<tr><td style="padding:0 22px">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
        f'style="{_TYPED};font-size:12px;color:#47341d"><tr>'
        f'<td style="{field};width:45%"><span style="color:#877152">To:</span> '
        f"{esc(email.power_name)}</td>"
        f'<td style="{field}"><span style="color:#877152">Match:</span> '
        f"{esc(email.game_name)}</td>"
        "</tr></table></td></tr>"
        f"{_telegram_body(email, paragraphs)}"
        '<tr><td style="padding:14px 22px 22px">'
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>'
        '<td style="background:#3a2a1c;border:1px solid #1f140a">'
        f'<a href="{esc(email.game_link)}" style="display:inline-block;padding:10px 22px;'
        f'{_TYPED};font-size:14px;letter-spacing:.1em;color:#f1d68c;text-decoration:none">'
        f"{esc(link_label)}</a></td></tr></table></td></tr>"
        f'<tr><td style="{_CELL.format(pad="12px 22px 14px")};background:#e6d29c;'
        'border-top:1px dashed #a88a4e;font-size:12px;line-height:1.5;color:#65502f">'
        f'{esc(_FOOTER)} <a href="{esc(email.unsubscribe_link)}" style="{link}">'
        "Stop turn emails</a>.<br>"
        f'Questions? <a href="mailto:{CONTACT_EMAIL}" style="{link}">{CONTACT_EMAIL}</a>'
        "</td></tr></table></td></tr></table>"
    )


def build_message(email: TurnEmail, sender: str, to: str) -> dict[str, Any]:
    """The Resend email object for one reader, with one-click unsubscribe headers (RFC 8058)."""
    subject, paragraphs, link_label = _lines(email)
    text = "\n\n".join(
        [
            *paragraphs,
            f"{link_label}: {email.game_link}",
            f"{_FOOTER}\nStop turn emails: {email.unsubscribe_link}\nQuestions? {CONTACT_EMAIL}",
        ]
    )
    page = _telegram(email, paragraphs, link_label)
    return {
        "from": sender,
        "to": [to],
        "subject": subject,
        "text": text,
        "html": page,
        "headers": {
            "List-Unsubscribe": f"<{email.unsubscribe_link}>",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
    }
