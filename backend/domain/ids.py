"""Identifiers the whole backend agrees on."""

# The bundled default Map Pack identifier.
DEFAULT_MAP_ID = "europe_1901"

# The name shown when an account's own name is not known. No account may take it; one that has not
# chosen a name is stored with a generated one ("Envoy 4821", `generate_display_name()`).
DEFAULT_DISPLAY_NAME = "Envoy"

# The seat id a finished game keeps for a player whose account was deleted (#591). It names no
# account, so nobody can sign in as it, and no guest may claim it either. In the database the seat
# row's `user_id` and `guest_id` are both null (`on delete set null`).
DELETED_ACCOUNT_ID = "deleted-account"

# The name such a seat shows.
DELETED_ACCOUNT_NAME = "Former envoy"
