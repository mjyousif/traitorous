"""Application services: turn orchestration, readiness, request guards, search, profiles and map
pack validation. They join the pure rules engine (`engine/`) to state (`storage/`), sockets
(`ws/`) and asset checks (`security/`), so `engine/` never has to import them."""
