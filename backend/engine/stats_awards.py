"""War Ledger awards: the end-of-campaign superlatives picked from each power's statistics."""

from collections.abc import Sequence

from domain.board import PowerId
from domain.stats import CampaignAward, PowerStats


def compute_awards(
    stats: dict[PowerId, PowerStats],
    powers_ordered: Sequence[PowerId],
) -> list[CampaignAward]:
    award_specs = [
        (
            "kingmaker",
            "Kingmaker",
            "Most Foreign Supports Given",
            lambda s: s.foreign_supports_given,
            lambda n: f"{n} support{'s' if n != 1 else ''}",
        ),
        (
            "iron_chancellor",
            "Iron Chancellor",
            "Most Enemy Units Dislodged",
            lambda s: s.enemies_dislodged,
            lambda n: f"{n} dislodged",
        ),
        (
            "grand_admiral",
            "Grand Admiral",
            "Most Convoys Executed",
            lambda s: s.convoys_executed,
            lambda n: f"{n} convoy{'s' if n != 1 else ''}",
        ),
        (
            "attrition_magnet",
            "Attrition Magnet",
            "Most Units Lost & Disbanded",
            lambda s: s.units_destroyed + s.units_disbanded,
            lambda n: f"{n} lost",
        ),
        (
            "silver_tongue",
            "Silver Tongue",
            "Most Press Messages Sent",
            lambda s: s.press_messages_sent,
            lambda n: f"{n} message{'s' if n != 1 else ''}",
        ),
    ]
    fallback_specs = [
        (
            "expansionist",
            "Imperial Expansionist",
            "Most Supply Centers Captured",
            lambda s: s.scs_captured,
            lambda n: f"{n} captured",
        ),
        (
            "industrialist",
            "War Industrialist",
            "Most Units Commissioned",
            lambda s: s.units_built,
            lambda n: f"{n} built",
        ),
        (
            "tactician",
            "Master Tactician",
            "Successful Offensives",
            lambda s: s.moves_succeeded,
            lambda n: f"{n} move{'s' if n != 1 else ''}",
        ),
    ]

    awards: list[CampaignAward] = []

    def _pick_leader(metric_fn) -> tuple[PowerId, int] | None:
        best_power: PowerId | None = None
        best_val = 0
        for p in powers_ordered:
            val = metric_fn(stats[p])
            if val > best_val:
                best_val = val
                best_power = p
        if best_power is None or best_val <= 0:
            return None
        return best_power, best_val

    for award_id, title, subtitle, metric_fn, format_fn in award_specs:
        leader = _pick_leader(metric_fn)
        if leader:
            pwr, val = leader
            awards.append(
                CampaignAward(
                    id=award_id,
                    title=title,
                    subtitle=subtitle,
                    power=pwr,
                    value=format_fn(val),
                    count=val,
                )
            )

    if len(awards) < 4:
        for award_id, title, subtitle, metric_fn, format_fn in fallback_specs:
            if len(awards) >= 4:
                break
            leader = _pick_leader(metric_fn)
            if leader:
                pwr, val = leader
                awards.append(
                    CampaignAward(
                        id=award_id,
                        title=title,
                        subtitle=subtitle,
                        power=pwr,
                        value=format_fn(val),
                        count=val,
                    )
                )

    return awards
