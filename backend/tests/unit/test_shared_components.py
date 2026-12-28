"""Unit tests for consolidated backend shared components across domain, storage, security, and engine."""

import asyncio
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest
from domain.board import (
    ProvinceInfo,
    ProvinceType,
    Unit,
    UnitType,
    base_province,
    format_location,
    split_province_code,
)
from domain.game_state import GameBan, GameParticipant, MultiplayerGameSummary
from domain.ids import DELETED_ACCOUNT_ID
from domain.orders import Order, OrderType
from domain.time_utils import (
    epoch_to_iso_timestamp,
    iso_timestamp,
    parse_iso_timestamp_to_epoch,
    parse_iso_utc,
)
from engine.adjustments import (
    adjustment_allowance,
    build_slot_id,
    build_slot_power,
    build_slot_province,
    parse_build_slot,
    select_build_orders,
    select_disband_orders,
    sort_by_pick_priority,
    validate_fleet_build_location,
)
from security.origins import extract_single_host, is_ip_address, origin_key, www_sibling_key
from security.rate_limit import RateLimited, SlidingWindowLimiter, client_address
from security.visibility import can_view_private_summary_metadata, find_participant_for_user
from storage.identity_codec import (
    decode_actor_identity,
    decode_actor_ref,
    is_valid_uuid,
    sanitize_public_name,
    serialize_actor_identity,
    serialize_actor_ref,
)
from storage.postgrest import chunked_read_in, dedupe_valid, encode_in_list
from storage.write_coalescer import CoalescedGameWriter, is_persisted_game_id

UUID_A = "11111111-1111-1111-1111-111111111111"
UUID_B = "22222222-2222-2222-2222-222222222222"


def test_time_utils_roundtrip_and_invalid_inputs():
    dt = parse_iso_utc("2026-05-01T12:30:00Z")
    assert dt == datetime(2026, 5, 1, 12, 30, tzinfo=UTC)
    assert parse_iso_utc("2026-05-01T12:30:00") == dt
    assert parse_iso_utc("not-a-date") is None
    assert parse_iso_utc(None) is None

    epoch = parse_iso_timestamp_to_epoch("2026-05-01T12:30:00Z")
    assert epoch == pytest.approx(dt.timestamp())
    assert iso_timestamp("2026-05-01T12:30:00Z") == pytest.approx(dt.timestamp())
    assert iso_timestamp("bad") == 0.0
    assert epoch_to_iso_timestamp(epoch) == "2026-05-01T12:30:00+00:00"
    assert epoch_to_iso_timestamp(None) is None


def test_board_province_and_unit_location_helpers():
    assert split_province_code("SPA/SC") == ("SPA", "SC")
    assert split_province_code("PAR") == ("PAR", None)
    assert base_province("STP/NC") == "STP"
    assert format_location("SPA", "NC") == "SPA/NC"
    assert format_location("PAR", None) == "PAR"

    fleet = Unit(
        id="FRA_F_SPA", power="FRANCE", unit_type=UnitType.FLEET, province="SPA", coast="SC"
    )
    army = Unit(id="FRA_A_PAR", power="FRANCE", unit_type=UnitType.ARMY, province="PAR")
    assert fleet.location == "SPA/SC"
    assert fleet.engine_key == "F SPA/SC"
    assert army.location == "PAR"
    assert army.engine_key == "A PAR"


def test_identity_codec_strips_pii_and_roundtrips_refs():
    assert is_valid_uuid(UUID_A)
    assert not is_valid_uuid("guest")
    assert sanitize_public_name("  Metternich  ") == "Metternich"
    assert sanitize_public_name("alice@example.com") is None

    assert serialize_actor_ref(UUID_A) == (UUID_A, None)
    assert serialize_actor_ref("bot_bismarck") == (None, "bot_bismarck")
    assert serialize_actor_ref(DELETED_ACCOUNT_ID) == (None, None)
    assert serialize_actor_ref("leak@example.com") == (None, "guest")
    assert decode_actor_ref(UUID_A, "ignored") == UUID_A
    assert decode_actor_ref(None, "bot_bismarck") == "bot_bismarck"
    assert decode_actor_ref(None, None) is None

    assert serialize_actor_identity(UUID_A, "Alice") == (UUID_A, None, None)
    assert serialize_actor_identity("bot_bismarck", "Otto") == (None, "bot_bismarck", "Otto")
    assert serialize_actor_identity("bot_bismarck", "otto@example.com") == (
        None,
        "bot_bismarck",
        None,
    )
    assert decode_actor_identity(UUID_A, None, "Old") == (UUID_A, "Envoy")
    assert decode_actor_identity(None, "bot_bismarck", "Otto") == ("bot_bismarck", "Otto")
    assert decode_actor_identity(None, None, None)[0] == DELETED_ACCOUNT_ID


def test_write_coalescer_coalesces_and_retries_on_failure(monkeypatch):
    from storage import supabase

    monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)
    assert is_persisted_game_id("mp_abc123")
    assert is_persisted_game_id("saved_abc123")
    assert is_persisted_game_id("solo_abc123")
    assert not is_persisted_game_id("sbx_12345678")
    assert is_persisted_game_id("mp_abc123", require_match_prefix=True)
    assert not is_persisted_game_id("saved_abc123", require_match_prefix=True)

    async def scenario():
        writer = CoalescedGameWriter()
        calls: list[int] = []
        started = asyncio.Event()
        gate = asyncio.Event()

        async def save_fn(gid: str) -> bool:
            calls.append(len(calls) + 1)
            started.set()
            await gate.wait()
            return len(calls) > 1  # Fail first, succeed second

        first = asyncio.create_task(writer.save("mp_1", save_fn))
        await started.wait()
        second = asyncio.create_task(writer.save("mp_1", save_fn))
        waiter = asyncio.create_task(writer.wait_if_running("mp_1"))
        gate.set()
        await asyncio.gather(first, second, waiter)
        assert len(calls) == 2
        assert "mp_1" not in writer.unsaved

        async def always_fail(_gid: str) -> bool:
            return False

        await writer.save("mp_2", always_fail)
        assert "mp_2" in writer.unsaved
        writer.discard("mp_2")
        assert "mp_2" not in writer.unsaved

    asyncio.run(scenario())


def test_postgrest_helpers_encode_dedupe_and_chunk(monkeypatch):
    assert encode_in_list(["a", "b,c"]) == "(a,b%2Cc)"
    assert dedupe_valid([UUID_A, "bad", UUID_A, UUID_B], is_valid_uuid) == [UUID_A, UUID_B]

    seen_urls: list[str] = []

    async def fake_read_list(_op: str, url: str, _headers: dict, **_kwargs):
        seen_urls.append(url)
        return [{"url": url}]

    monkeypatch.setattr("storage.postgrest.is_persistence_enabled", lambda: True)
    monkeypatch.setattr("storage.postgrest.get_supabase_url", lambda: "https://db.example")
    monkeypatch.setattr("storage.postgrest.get_headers", lambda: {"apikey": "k"})
    monkeypatch.setattr("storage.postgrest._execute_read_list", fake_read_list)

    async def scenario():
        rows = await chunked_read_in(
            "test_op",
            "profiles",
            "id",
            ["1", "2", "1", "3", "4", "5"],
            select="id",
            validator=str.isdigit,
            chunk_size=2,
        )
        assert len(seen_urls) == 3
        assert "id=in.(1,2)&select=id" in seen_urls[0]
        assert "id=in.(3,4)&select=id" in seen_urls[1]
        assert "id=in.(5)&select=id" in seen_urls[2]
        assert rows is not None and len(rows) == 3

    asyncio.run(scenario())


def test_sliding_window_limiter_and_client_address(monkeypatch):
    now = 100.0
    monkeypatch.setattr("security.rate_limit.time.monotonic", lambda: now)
    limiter: SlidingWindowLimiter[str] = SlidingWindowLimiter(limit=2, window=10.0)
    t1 = limiter.consume("ip1")
    limiter.consume("ip1")
    with pytest.raises(RateLimited):
        limiter.consume("ip1")
    limiter.release("ip1", t1)
    limiter.consume("ip1")
    now = 111.0
    limiter.consume("ip1")

    req = SimpleNamespace(
        headers={"x-forwarded-for": "203.0.113.9, 10.0.0.1"},
        client=SimpleNamespace(host="127.0.0.1"),
    )
    # Trusts the last X-Forwarded-For entry appended by Cloud Run, never the spoofable leading one.
    assert client_address(req) == "10.0.0.1"


def test_origins_helpers():
    assert is_ip_address("127.0.0.1")
    assert is_ip_address("::1")
    assert not is_ip_address("traitoro.us")
    assert origin_key("https://Traitoro.us/lobby") == ("https", "traitoro.us", 443)
    assert origin_key("http://localhost:5173/game") == ("http", "localhost", 5173)
    assert www_sibling_key(("https", "traitoro.us", 443)) == ("https", "www.traitoro.us", 443)
    assert www_sibling_key(("https", "www.traitoro.us", 443)) == ("https", "traitoro.us", 443)
    assert www_sibling_key(("https", "api.traitoro.us", 443)) is None
    assert (
        extract_single_host([(b"host", b"Traitoro.us:443")], strip_https_port=True) == "traitoro.us"
    )
    assert extract_single_host([(b"host", b"a.com"), (b"host", b"b.com")]) is None
    assert extract_single_host([(b"host", b"bad host/path")]) is None


def test_engine_adjustments_helpers():
    slot = build_slot_id("FRANCE", "PAR")
    assert slot == "BUILD_FRANCE_PAR"
    assert parse_build_slot(slot) == ("FRANCE", "PAR")
    assert build_slot_power(slot) == "FRANCE"
    assert build_slot_province(slot) == "PAR"
    assert parse_build_slot("FRA_A_PAR") is None

    builds = {"FRANCE": {"count": 2, "homes": ["PAR", "MAR"]}, "ITALY": {"count": -1, "homes": []}}
    assert adjustment_allowance(builds, "FRANCE").max_builds == 2
    assert adjustment_allowance(builds, "ITALY").disbands_needed == 1

    u1 = Unit(id="ITA_A_ROM", power="ITALY", unit_type=UnitType.ARMY, province="ROM")
    o_dis = Order(
        unit_id="ITA_A_ROM",
        power="ITALY",
        unit_type=UnitType.ARMY,
        origin="ROM",
        order_type=OrderType.DISBAND,
        is_explicit=True,
        picked_seq=1,
    )
    o_bld1 = Order(
        unit_id="BUILD_FRANCE_PAR",
        power="FRANCE",
        unit_type=UnitType.ARMY,
        origin="PAR",
        order_type=OrderType.BUILD,
        is_explicit=True,
        picked_seq=1,
    )
    o_bld2 = Order(
        unit_id="BUILD_FRANCE_MAR",
        power="FRANCE",
        unit_type=UnitType.FLEET,
        origin="MAR",
        order_type=OrderType.BUILD,
        is_explicit=True,
        picked_seq=2,
    )
    orders = {"ITA_A_ROM": o_dis, o_bld1.unit_id: o_bld1, o_bld2.unit_id: o_bld2}
    assert select_disband_orders([u1], orders, "ITALY") == [o_dis]
    selected = select_build_orders({"ITA_A_ROM"}, orders, "FRANCE", ["PAR", "MAR"])
    assert [o.origin for o in sort_by_pick_priority(selected, keep_first=True)] == ["MAR", "PAR"]
    assert [o.origin for o in sort_by_pick_priority(selected, keep_first=False)] == ["PAR", "MAR"]

    land = ProvinceInfo(id="PAR", name="Paris", type=ProvinceType.LAND, is_supply_center=True)
    coast = ProvinceInfo(
        id="MAR", name="Marseilles", type=ProvinceType.COAST, is_supply_center=True
    )
    split = ProvinceInfo(
        id="SPA", name="Spain", type=ProvinceType.COAST, is_supply_center=True, coasts=["NC", "SC"]
    )
    assert validate_fleet_build_location(land, "PAR", None) is not None
    assert validate_fleet_build_location(coast, "MAR", None) is None
    assert validate_fleet_build_location(coast, "MAR", "SC") is not None
    assert validate_fleet_build_location(split, "SPA", None) is not None
    assert validate_fleet_build_location(split, "SPA", "SC") is None


def test_visibility_helpers_respect_host_ban_and_surrender():
    summary = MultiplayerGameSummary(
        game_id="mp_priv",
        name="Secret",
        creator_id=UUID_A,
        created_at="2026-01-01T00:00:00Z",
        is_private=True,
        has_passcode=True,
        participants={
            "FRANCE": GameParticipant(
                user_id=UUID_A,
                display_name="Host",
                power="FRANCE",
                joined_at="2026-01-01T00:00:00Z",
            )
        },
        surrendered_participants=[
            GameParticipant(
                user_id=UUID_B,
                display_name="Quit",
                power="GERMANY",
                joined_at="2026-01-01T00:00:00Z",
                surrendered=True,
            )
        ],
    )
    part, surr = find_participant_for_user(summary, UUID_B)
    assert part is not None and part.power == "GERMANY" and surr is True
    assert can_view_private_summary_metadata(summary, UUID_A) is True
    assert can_view_private_summary_metadata(summary, UUID_B) is True
    assert can_view_private_summary_metadata(summary, "stranger") is False

    summary.bans.append(
        GameBan(
            user_id=UUID_B,
            display_name="Quit",
            reason="host_ban",
            banned_by=UUID_A,
            banned_at="2026-01-02T00:00:00Z",
        )
    )
    assert can_view_private_summary_metadata(summary, UUID_B) is False
