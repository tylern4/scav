import math

EARTH_RADIUS_M = 6_371_000.0


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlmb = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlmb / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(a)))


def dms_to_decimal(degrees, minutes, seconds, ref: str) -> float:
    """Convert an EXIF GPS degree/minute/second triple + N/S/E/W ref to decimal degrees."""
    value = float(degrees) + float(minutes) / 60 + float(seconds) / 3600
    if str(ref).strip().upper() in ("S", "W"):
        value = -value
    return value
