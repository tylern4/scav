"""Extract GPS coordinates and capture time from photo bytes (EXIF)."""

from dataclasses import dataclass
from datetime import datetime, timezone
from io import BytesIO

from PIL import Image, ImageOps

from .geo import dms_to_decimal

# Support iPhone HEIC photos (decode + EXIF) when available.
try:
    import pillow_heif

    pillow_heif.register_heif_opener()
except Exception:  # pragma: no cover
    pass

_HEIC_BRANDS = {b"heic", b"heix", b"heim", b"heis", b"hevc", b"hevx", b"mif1", b"msf1"}


def is_heic(data: bytes) -> bool:
    return len(data) >= 12 and data[4:8] == b"ftyp" and data[8:12] in _HEIC_BRANDS


def decode_heic_to_jpeg(data: bytes) -> bytes:
    """Convert an HEIC photo to JPEG bytes (browsers can't display HEIC).
    Returns the original bytes unchanged if conversion isn't possible."""
    if not is_heic(data):
        return data
    try:
        with Image.open(BytesIO(data)) as img:
            img = ImageOps.exif_transpose(img).convert("RGB")
            out = BytesIO()
            img.save(out, format="JPEG", quality=88)
            return out.getvalue()
    except Exception:
        return data


@dataclass
class PhotoExif:
    latitude: float | None = None
    longitude: float | None = None
    taken_at: datetime | None = None


def _rationals(value) -> list[float]:
    out = []
    for part in value or ():
        if hasattr(part, "numerator"):
            out.append(part.numerator / part.denominator if part.denominator else 0.0)
        else:
            out.append(float(part))
    return out


def parse_exif(data: bytes) -> PhotoExif:
    """Best-effort EXIF parse; never raises — photos without EXIF just return Nones."""
    result = PhotoExif()
    try:
        with Image.open(BytesIO(data)) as img:
            exif = img.getexif()
            if not exif:
                return result
            taken = exif.get(0x9003) or exif.get(0x0132)  # DateTimeOriginal / DateTime
            if not taken and hasattr(exif, "get_ifd"):
                try:
                    taken = exif.get_ifd(0x8769).get(0x9003)  # Exif IFD -> DateTimeOriginal
                except Exception:
                    taken = None
            if taken:
                try:
                    dt = datetime.strptime(str(taken).strip(), "%Y:%m:%d %H:%M:%S")
                    result.taken_at = dt.replace(tzinfo=timezone.utc)
                except ValueError:
                    pass
            gps_ifd = exif.get_ifd(0x8825) if hasattr(exif, "get_ifd") else None
            if gps_ifd:
                lat = _rationals(gps_ifd.get(2))
                lon = _rationals(gps_ifd.get(4))
                if len(lat) >= 3 and len(lon) >= 3:
                    result.latitude = dms_to_decimal(lat[0], lat[1], lat[2], gps_ifd.get(1, "N"))
                    result.longitude = dms_to_decimal(lon[0], lon[1], lon[2], gps_ifd.get(3, "E"))
    except Exception:
        return PhotoExif()
    return result


def strip_exif(data: bytes) -> bytes:
    """Return image bytes with EXIF removed, for safe display/storage copies if needed."""
    try:
        with Image.open(BytesIO(data)) as img:
            img = ImageOps.exif_transpose(img)
            out = BytesIO()
            img.save(out, format=img.format or "JPEG")
            return out.getvalue()
    except Exception:
        return data
