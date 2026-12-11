"""What a turn email says (#494). Pure: no I/O.

An email names only what every player in the match can already see: the match's name, the turn
that resolved, the reader's own power, the next deadline and (at the end) the winner. Never
orders, press, other players' names or the match's passcode.
"""

import html
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any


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


def format_deadline(deadline: float) -> str:
    """'Sat 12 Dec, 18:00 UTC'. Readers are anywhere, so the time is given in UTC."""
    moment = datetime.fromtimestamp(deadline, tz=UTC)
    return f"{moment:%a} {moment.day} {moment:%b}, {moment:%H:%M} UTC"


def _lines(email: TurnEmail) -> tuple[str, list[str], str]:
    """The subject, the body's paragraphs (plain text) and the label of the link to the match."""
    if email.winner_name:
        subject = f"{email.game_name}: {email.winner_name} has won"
        body = [
            f"{email.resolved} has resolved in {email.game_name}, and {email.winner_name} has "
            "won the game."
        ]
        return subject, body, "See the final board"
    subject = f"{email.game_name}: {email.resolved} resolved"
    due = f"{email.next_turn} orders for {email.power_name} are due"
    due += f" by {format_deadline(email.deadline)}." if email.deadline else "."
    return subject, [f"{email.resolved} has resolved in {email.game_name}.", due], "Open the match"


def build_message(email: TurnEmail, sender: str, to: str) -> dict[str, Any]:
    """The Resend email object for one reader, with one-click unsubscribe headers (RFC 8058)."""
    subject, paragraphs, link_label = _lines(email)
    footer = "You get these emails because you play in this match on Traitorous."
    text = "\n\n".join(
        [
            *paragraphs,
            f"{link_label}: {email.game_link}",
            f"{footer}\nStop turn emails: {email.unsubscribe_link}",
        ]
    )
    esc = html.escape
    body_html = "".join(f"<p>{esc(p)}</p>" for p in paragraphs)
    page = (
        '<div style="font-family:Georgia,serif;font-size:16px;line-height:1.5;color:#222">'
        f"{body_html}"
        f'<p><a href="{esc(email.game_link)}">{esc(link_label)}</a></p>'
        f'<p style="font-size:13px;color:#666">{esc(footer)} '
        f'<a href="{esc(email.unsubscribe_link)}">Stop turn emails</a>.</p>'
        "</div>"
    )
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
