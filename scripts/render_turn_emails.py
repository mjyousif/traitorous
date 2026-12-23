#!/usr/bin/env python3
"""Render turn emails (#494) as an inbox would show them, and screenshot them for a PR.

Builds each sample email with `services/notifications/turn_email.build_message`, wraps its HTML in
a plain inbox frame (sender, subject, body) and screenshots it at desktop (1440x900) and phone
(390x844) sizes with Playwright's Chrome from `frontend/node_modules` (run `npm ci` there first).

    python scripts/render_turn_emails.py                    # this checkout -> artifacts/e2e/turn_email/
    python scripts/render_turn_emails.py --ref origin/main  # the emails as of a git ref, for "before"

Files are named `<label>_<case>_<desktop|phone>.png`, where the label is `after` for the checkout
and `before` with `--ref`. Pass `--no-screenshots` to write only the `.html` pages.
"""

import argparse
import html
import importlib.util
import subprocess
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path
from types import ModuleType

REPO_ROOT = Path(__file__).resolve().parent.parent
MODULE_PATH = "backend/services/notifications/turn_email.py"
SIZES = {"desktop": (1440, 900), "phone": (390, 844)}
NPX = "npx.cmd" if sys.platform == "win32" else "npx"

# One sample per kind of email: a running clock, no clock, retreats, and the end of a match.
DEADLINE = datetime(2026, 12, 12, 23, 28, tzinfo=UTC).timestamp()
CASES: dict[str, dict] = {
    "movement": {
        "resolved": "Spring 1901 Movement",
        "next_turn": "Fall 1901 Movement",
        "deadline": DEADLINE,
    },
    "retreats": {
        "resolved": "Fall 1901 Movement",
        "next_turn": "Fall 1901 Retreats",
        "deadline": DEADLINE,
    },
    "adjustments_no_clock": {
        "resolved": "Fall 1901 Movement",
        "next_turn": "Winter 1901 Adjustments",
    },
    "game_over": {"resolved": "Fall 1907 Movement", "winner_name": "French Republic"},
    "draw": {
        "resolved": "Fall 1905 Movement",
        "is_draw": True,
        "draw_powers": ("French Republic", "German Empire"),
    },
}


def load_module(ref: str | None) -> ModuleType:
    """turn_email.py from this checkout, or as it was at `ref`. It imports only the stdlib."""
    if ref is None:
        path = REPO_ROOT / MODULE_PATH
    else:
        source = subprocess.run(  # noqa: S603 - fixed command, ref is a local CLI argument
            ["git", "show", f"{ref}:{MODULE_PATH}"],  # noqa: S607 - git from PATH
            cwd=REPO_ROOT,
            check=True,
            capture_output=True,
            text=True,
            encoding="utf-8",
        ).stdout
        path = Path(tempfile.mkdtemp()) / "turn_email.py"
        path.write_text(source, encoding="utf-8")
    spec = importlib.util.spec_from_file_location("turn_email_render", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def inbox_page(message: dict, caption: str) -> str:
    """The email's HTML inside a plain frame that shows the sender and subject above it."""
    esc = html.escape
    return (
        '<!doctype html><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '<body style="margin:0;background:#f1f3f4;font-family:Arial,sans-serif">'
        '<div style="max-width:720px;margin:16px auto;background:#fff;border-radius:8px;'
        'padding:20px 24px;box-shadow:0 1px 3px #0003">'
        f'<div style="font-size:12px;color:#888;text-transform:uppercase">{esc(caption)}</div>'
        f'<h1 style="font-size:20px;font-weight:normal;margin:8px 0 12px">'
        f"{esc(message['subject'])}</h1>"
        f'<div style="font-size:13px;color:#555;margin-bottom:16px"><b>{esc(message["from"])}</b>'
        f"<br>to {esc(message['to'][0])}</div>"
        '<hr style="border:0;border-top:1px solid #eee;margin:0 0 16px">'
        f"{message['html']}</div></body>"
    )


def screenshot(page: Path, out: Path, size: tuple[int, int]) -> None:
    subprocess.run(  # noqa: S603 - fixed command, paths built here
        [
            NPX,
            "playwright",
            "screenshot",
            f"--viewport-size={size[0]},{size[1]}",
            page.resolve().as_uri(),
            str(out.resolve()),
        ],
        cwd=REPO_ROOT / "frontend",
        check=True,
        capture_output=True,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--ref", help="Render turn_email.py as of this git ref (label 'before')")
    parser.add_argument("--out", type=Path, default=REPO_ROOT / "artifacts/e2e/turn_email")
    parser.add_argument("--no-screenshots", action="store_true")
    args = parser.parse_args()

    import dataclasses

    module = load_module(args.ref)
    supported_fields = {f.name for f in dataclasses.fields(module.TurnEmail)}
    label = "before" if args.ref else "after"
    args.out.mkdir(parents=True, exist_ok=True)
    for case, fields in CASES.items():
        if not set(fields).issubset(supported_fields):
            print(f"Skipping {case} for {label} (unsupported fields)")
            continue
        email = module.TurnEmail(
            game_name="freetvs's Grand Campaign",
            power_name="French Republic",
            game_link="https://traitoro.us/game/mp_abc",
            unsubscribe_link="https://traitoro.us/api/notifications/unsubscribe/tok",
            **fields,
        )
        message = module.build_message(
            email, "Traitorous <turns@mail.traitoro.us>", "player@example.com"
        )
        page = args.out / f"{label}_{case}.html"
        page.write_text(
            inbox_page(message, f"{label} · {case.replace('_', ' ')}"), encoding="utf-8"
        )
        print(f"{page.name}: {message['subject']}")
        if not args.no_screenshots:
            for size_name, size in SIZES.items():
                screenshot(page, args.out / f"{label}_{case}_{size_name}.png", size)


if __name__ == "__main__":
    main()
