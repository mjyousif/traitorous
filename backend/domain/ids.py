"""Identifiers the whole backend agrees on."""

# The shared default game every visitor loads. It is never saved, deleted or evicted.
DEFAULT_GAME_ID = "proto_1901"

# The bundled default Map Pack identifier.
DEFAULT_MAP_ID = "europe_1901"

# The seat id a finished game keeps for a player whose account was deleted (#591). It names no
# account, so nobody can sign in as it, and no guest may claim it either. In the database the seat
# row's `user_id` and `guest_id` are both null (`on delete set null`).
DELETED_ACCOUNT_ID = "deleted-account"

# The name such a seat shows.
DELETED_ACCOUNT_NAME = "Former envoy"
