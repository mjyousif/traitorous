"""Idempotent CLI backfill of finished games' stats records (`public.game_results`, issue #492).

Records every won multiplayer match that has no record yet, and records again any whose record
is stale: built by older record code (`record_version`), or from a different number of phases
or another winner than the game has now. Safe to run any number of times; each record is
replaced in one transaction by `record_game_result`.

Games won after this feature shipped are recorded when they are won, and the ledger read records
any game someone opens first, so the script only fills in games nobody has looked at since.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from domain.game_record import RECORD_VERSION  # noqa: E402
from engine.game_record import build_game_record, is_stats_eligible  # noqa: E402
from storage import supabase  # noqa: E402
from storage.game_results import load_result_index, record_result_in_db  # noqa: E402
from storage.phases import load_all_phases_from_db  # noqa: E402
from storage.supabase_http import close_http_client, is_persistence_enabled  # noqa: E402


async def backfill(*, dry_run: bool = False, game_ids: list[str] | None = None) -> int:
    """Record what is missing or stale; return the process exit code."""
    summaries = await supabase.load_all_summaries_from_db()
    recorded = await load_result_index()

    eligible = {
        gid: s
        for gid, s in summaries.items()
        if is_stats_eligible(gid, s) and (not game_ids or gid in game_ids)
    }
    written = skipped = failed = 0
    for gid, summary in sorted(eligible.items()):
        # The game row only: phases are read just for games that need recording.
        loaded = await supabase.load_game_from_db(gid)
        if loaded is None or loaded.state.winner is None:
            skipped += 1
            continue
        stored = recorded.get(loaded.db_id or "")
        if stored == (loaded.phase_count, loaded.state.winner, RECORD_VERSION):
            skipped += 1
            continue

        history = await load_all_phases_from_db(gid, db_id=loaded.db_id)
        record = build_game_record(history, loaded.state, loaded.summary or summary)
        reason = "missing" if stored is None else "stale"
        if dry_run:
            print(f"[dry-run] Would record '{gid}' ({reason}, {record.phase_count} phases)")
            written += 1
            continue
        if await record_result_in_db(gid, record, db_id=loaded.db_id):
            print(f"Recorded '{gid}' ({reason}, {record.phase_count} phases, {record.winner} won)")
            written += 1
        else:
            print(f"Failed to record '{gid}'", file=sys.stderr)
            failed += 1

    verb = "Would record" if dry_run else "Recorded"
    print(f"{verb} {written}, up to date {skipped}, failed {failed} of {len(eligible)} games.")
    return 1 if failed else 0


async def _run(dry_run: bool, game_ids: list[str] | None) -> int:
    try:
        return await backfill(dry_run=dry_run, game_ids=game_ids)
    finally:
        await close_http_client()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Record finished games' statistics into public.game_results."
    )
    parser.add_argument(
        "--game",
        dest="game_ids",
        action="append",
        help="Only this room code (repeatable). Defaults to every finished match.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="List what would be recorded without writing to Supabase.",
    )
    args = parser.parse_args(argv)
    if not is_persistence_enabled():
        print(
            "Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.",
            file=sys.stderr,
        )
        return 1
    return asyncio.run(_run(args.dry_run, args.game_ids))


if __name__ == "__main__":
    raise SystemExit(main())
