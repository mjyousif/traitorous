"""Movement orders in the usual short notation, such as `A PAR - BUR` and `F STP/SC - BOT`.

`openings.json` lists its orders this way, and the played moves in finished games' records are
counted under this text, so a change here has to carry both along.
"""

from domain.board import Unit, format_location
from domain.orders import Order, OrderType


def movement_notation(order: Order, units_by_prov: dict[str, Unit]) -> str | None:
    """`order` in short notation, or None if it is incomplete or not for a movement phase.

    `units_by_prov` has the unit that a support or convoy names, which is taken for an army when
    it is not there. A convoyed move reads like any other.
    """
    unit = f"{order.unit_type.value} {format_location(order.origin, order.origin_coast)}"
    if order.order_type == OrderType.HOLD:
        return f"{unit} H"
    if order.order_type == OrderType.MOVE and order.target:
        return f"{unit} - {format_location(order.target, order.target_coast)}"
    if not order.aux_unit_origin or not order.target:
        # A support with no target is a draft, never a support to hold (#771).
        return None
    named = units_by_prov.get(order.aux_unit_origin)
    other = named.engine_key if named else f"A {order.aux_unit_origin}"
    if order.order_type == OrderType.SUPPORT:
        is_hold = order.target == order.aux_unit_origin
        return f"{unit} S {other}" if is_hold else f"{unit} S {other} - {order.target}"
    if order.order_type == OrderType.CONVOY:
        return f"{unit} C {other} - {order.target}"
    return None
