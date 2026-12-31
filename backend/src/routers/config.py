from fastapi import APIRouter

from ..apple_token import apple_maps_configured, create_mapkit_token
from ..config import settings

router = APIRouter(prefix="/config", tags=["config"])


@router.get("/maps")
def map_config():
    """Runtime map configuration for the frontend (public browser keys only).

    Falls back to OSM when the configured provider's key/token is missing,
    so the app always renders a working map.
    """
    provider = (settings.map_provider or "osm").lower()
    out: dict = {
        "provider": "osm",
        "mapquest_api_key": "",
        "google_maps_api_key": "",
        "apple_token": "",
    }
    if provider == "mapquest" and settings.mapquest_api_key.strip():
        out["provider"] = "mapquest"
        out["mapquest_api_key"] = settings.mapquest_api_key.strip()
    elif provider == "google" and settings.google_maps_api_key.strip():
        out["provider"] = "google"
        out["google_maps_api_key"] = settings.google_maps_api_key.strip()
    elif provider == "apple" and apple_maps_configured():
        token = create_mapkit_token()
        if token:
            out["provider"] = "apple"
            out["apple_token"] = token
    return out
