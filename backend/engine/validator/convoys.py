"""Whether fleets ordered to convoy form a connected chain for an army.

Canonical implementations live in `engine.reachability.sea_graph`; re-exported here for callers.
"""

from engine.reachability.sea_graph import has_active_convoy_chain, has_potential_convoy_chain

__all__ = ["has_active_convoy_chain", "has_potential_convoy_chain"]
