import math

EARTH_RADIUS_M = 6_371_000.0


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlmb = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlmb / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(a)))


def should_auto_approve(distance_meters: float | None, radius_meters: float | None) -> bool:
    """Auto-approve only when the photo is proven inside the completion circle.

    No circle configured -> approve. Circle configured but the photo has no
    EXIF location (distance unknown) -> do not approve; GM verifies manually.
    """
    if radius_meters is None:
        return True
    if distance_meters is None:
        return False
    return distance_meters <= radius_meters


def dms_to_decimal(degrees, minutes, seconds, ref: str) -> float:
    """Convert an EXIF GPS degree/minute/second triple + N/S/E/W ref to decimal degrees."""
    value = float(degrees) + float(minutes) / 60 + float(seconds) / 3600
    if str(ref).strip().upper() in ("S", "W"):
        value = -value
    return value
