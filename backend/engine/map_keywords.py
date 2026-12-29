"""Reserved python-diplomacy keyword and naming checks for custom Map Packs."""

import re

from diplomacy.engine.map import KEYWORDS
from domain.map_pack import NodeLayer
from domain.studio import MapValidationIssue, append_validation_issue
from engine.topology.diplomacy_map import normalize_map_alias, normalize_power_adjective

RESERVED_PROVINCE_IDS: frozenset[str] = frozenset({"CUT", "THE", "TSR", "VIA"})

RESERVED_POWER_DIRECTIVES: frozenset[str] = frozenset(
    {
        "VICTORY",
        "USE",
        "USES",
        "MAP",
        "BEGIN",
        "RULE",
        "RULES",
        "OWNS",
        "CENTERS",
        "INHABITS",
        "HOME",
        "HOMES",
        "UNITS",
        "A",
        "F",
        "DUMMY",
        "DUMMIES",
        "DROP",
        "AMEND",
        "WATER",
        "LAND",
        "COAST",
        "PORT",
        "SHUT",
        "UNPLAYED",
        "NEUTRAL",
        "UNOWNED",
    }
)


def validate_datc_naming(nodes: NodeLayer, errors: list[MapValidationIssue]) -> None:
    """Reject reserved Diplomacy keywords, 1/3-char power IDs, and alias collisions."""
    prov_names: dict[str, str] = {}
    prov_ids = {pid.upper() for pid in nodes.provinces}

    for pid, prov in nodes.provinces.items():
        up_id = pid.strip().upper()
        if up_id in RESERVED_PROVINCE_IDS or up_id in KEYWORDS:
            append_validation_issue(
                errors,
                "error",
                "RESERVED_PROVINCE_ID",
                f"Province ID '{pid}' is a reserved python-diplomacy keyword (e.g. THE, CUT, TSR, VIA).",
                province_id=pid,
            )
        elif re.fullmatch(r"[A-Z0-9]{3}", up_id) and not re.search(r"[A-Z]{2}", up_id):
            append_validation_issue(
                errors,
                "error",
                "INVALID_PROVINCE_ID",
                f"Province ID '{pid}' must contain at least two consecutive letters (e.g. 'NAA', 'PAR') for DATC compatibility.",
                province_id=pid,
            )
        up_name = normalize_map_alias(prov.name).upper()
        if "->" in up_name:
            append_validation_issue(
                errors,
                "error",
                "RESERVED_PROVINCE_NAME",
                f"Province '{pid}' name cannot contain '->'.",
                province_id=pid,
            )
        elif up_name in KEYWORDS:
            append_validation_issue(
                errors,
                "error",
                "RESERVED_PROVINCE_NAME",
                f"Province name '{prov.name}' is a reserved python-diplomacy keyword.",
                province_id=pid,
            )
        elif up_name:
            other = prov_names.get(up_name)
            if other and other != pid:
                append_validation_issue(
                    errors,
                    "error",
                    "DUPLICATE_DATC_ALIAS",
                    f"Province '{pid}' shares name '{prov.name}' with '{other}'.",
                    province_id=pid,
                )
            else:
                prov_names[up_name] = pid

    for pwr in nodes.powers:
        up_power = pwr.id.strip().upper()
        if up_power in RESERVED_POWER_DIRECTIVES or up_power in KEYWORDS:
            append_validation_issue(
                errors,
                "error",
                "RESERVED_POWER_ID",
                f"Power ID '{pwr.id}' collides with a reserved .map directive or keyword.",
                power_id=pwr.id,
            )
        if len(up_power) in (1, 3):
            append_validation_issue(
                errors,
                "error",
                "INVALID_POWER_ID_LENGTH",
                f"Power ID '{pwr.id}' cannot be {len(up_power)} character(s) long in python-diplomacy (use 2 or 4+ characters).",
                power_id=pwr.id,
            )
        if up_power in prov_ids or up_power in prov_names:
            append_validation_issue(
                errors,
                "error",
                "DUPLICATE_DATC_ALIAS",
                f"Power ID '{pwr.id}' collides with a province ID or name.",
                power_id=pwr.id,
            )
        adj = normalize_power_adjective(pwr.adjective)
        if adj and adj != up_power and (adj in prov_ids or adj in prov_names):
            append_validation_issue(
                errors,
                "error",
                "DUPLICATE_DATC_ALIAS",
                f"Power adjective '{pwr.adjective}' collides with a province ID or name.",
                power_id=pwr.id,
            )
