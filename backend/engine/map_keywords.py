"""Reserved python-diplomacy keyword and naming checks for custom Map Packs."""

import re

from diplomacy.engine.map import KEYWORDS
from domain.map_pack import NodeLayer
from domain.studio import MapValidationIssue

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
            errors.append(
                MapValidationIssue(
                    code="RESERVED_PROVINCE_ID",
                    severity="error",
                    message=(
                        f"Province ID '{pid}' is a reserved python-diplomacy keyword "
                        "(e.g. THE, CUT, TSR, VIA)."
                    ),
                    province_id=pid,
                )
            )
        elif re.fullmatch(r"[A-Z0-9]{3}", up_id) and not re.search(r"[A-Z]{2}", up_id):
            errors.append(
                MapValidationIssue(
                    code="INVALID_PROVINCE_ID",
                    severity="error",
                    message=(
                        f"Province ID '{pid}' must contain at least two consecutive letters "
                        "(e.g. 'NAA', 'PAR') for DATC compatibility."
                    ),
                    province_id=pid,
                )
            )
        up_name = " ".join(prov.name.replace("=", "-").split()).upper()
        if "->" in up_name:
            errors.append(
                MapValidationIssue(
                    code="RESERVED_PROVINCE_NAME",
                    severity="error",
                    message=f"Province '{pid}' name cannot contain '->'.",
                    province_id=pid,
                )
            )
        elif up_name in KEYWORDS:
            errors.append(
                MapValidationIssue(
                    code="RESERVED_PROVINCE_NAME",
                    severity="error",
                    message=(
                        f"Province name '{prov.name}' is a reserved python-diplomacy keyword."
                    ),
                    province_id=pid,
                )
            )
        elif up_name:
            other = prov_names.get(up_name)
            if other and other != pid:
                errors.append(
                    MapValidationIssue(
                        code="DUPLICATE_DATC_ALIAS",
                        severity="error",
                        message=f"Province '{pid}' shares name '{prov.name}' with '{other}'.",
                        province_id=pid,
                    )
                )
            else:
                prov_names[up_name] = pid

    for pwr in nodes.powers:
        up_power = pwr.id.strip().upper()
        if up_power in RESERVED_POWER_DIRECTIVES or up_power in KEYWORDS:
            errors.append(
                MapValidationIssue(
                    code="RESERVED_POWER_ID",
                    severity="error",
                    message=(
                        f"Power ID '{pwr.id}' collides with a reserved .map directive or keyword."
                    ),
                    power_id=pwr.id,
                )
            )
        if len(up_power) in (1, 3):
            errors.append(
                MapValidationIssue(
                    code="INVALID_POWER_ID_LENGTH",
                    severity="error",
                    message=(
                        f"Power ID '{pwr.id}' cannot be {len(up_power)} character(s) long in "
                        "python-diplomacy (use 2 or 4+ characters)."
                    ),
                    power_id=pwr.id,
                )
            )
        if up_power in prov_ids or up_power in prov_names:
            errors.append(
                MapValidationIssue(
                    code="DUPLICATE_DATC_ALIAS",
                    severity="error",
                    message=f"Power ID '{pwr.id}' collides with a province ID or name.",
                    power_id=pwr.id,
                )
            )
        adj = " ".join(pwr.adjective.replace("=", "-").split()).upper()
        if adj and adj != up_power and (adj in prov_ids or adj in prov_names):
            errors.append(
                MapValidationIssue(
                    code="DUPLICATE_DATC_ALIAS",
                    severity="error",
                    message=f"Power adjective '{pwr.adjective}' collides with a province ID or name.",
                    power_id=pwr.id,
                )
            )
