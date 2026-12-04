"""Read-only runtime feature flag endpoint (`GET /api/features`)."""

from fastapi import APIRouter, Response
from features import FeatureFlags, get_feature_flags

router = APIRouter(tags=["Feature Flags"])


@router.get("/api/features", response_model=FeatureFlags)
def read_feature_flags(response: Response) -> FeatureFlags:
    """Return the active runtime feature flags (uncached so toggles apply on reload)."""
    response.headers["Cache-Control"] = "no-store"
    return get_feature_flags()
