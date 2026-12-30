"""Names on a map that players would mistake for one another."""

from domain.map_pack import NodeLayer
from domain.studio import MapValidationIssue, append_validation_issue


def _label(text: str) -> str:
    return " ".join(text.split()).upper()


def validate_unique_names(nodes: NodeLayer, errors: list[MapValidationIssue]) -> None:
    """Reject two provinces with one name, and a power called like a province."""
    prov_ids = set(nodes.provinces)
    prov_names: dict[str, str] = {}
    for pid, prov in nodes.provinces.items():
        name = _label(prov.name)
        other = prov_names.setdefault(name, pid) if name else pid
        if other != pid:
            append_validation_issue(
                errors,
                "error",
                "DUPLICATE_DATC_ALIAS",
                f"Province '{pid}' shares name '{prov.name}' with '{other}'.",
                province_id=pid,
            )

    for pwr in nodes.powers:
        if pwr.id in prov_ids or pwr.id in prov_names:
            append_validation_issue(
                errors,
                "error",
                "DUPLICATE_DATC_ALIAS",
                f"Power ID '{pwr.id}' collides with a province ID or name.",
                power_id=pwr.id,
            )
        adjective = _label(pwr.adjective).replace(" ", "_")  # As an ID would spell it.
        if adjective != pwr.id and (adjective in prov_ids or adjective in prov_names):
            append_validation_issue(
                errors,
                "error",
                "DUPLICATE_DATC_ALIAS",
                f"Power adjective '{pwr.adjective}' collides with a province ID or name.",
                power_id=pwr.id,
            )
