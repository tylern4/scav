"""Sign MapKit JS authorization tokens (ES256 JWT) for Apple Maps.

Apple requires a JWT signed with the .p8 private key from the Apple
Developer portal: header kid = key ID, iss = team ID, ~30 min expiry.
The private key can be supplied as PEM text, base64 DER (the raw .p8
contents), or via a file path (settings.apple_mapkit_private_key_path).
"""

import base64
import logging
import time
from pathlib import Path

import jwt

from .config import settings

log = logging.getLogger(__name__)


def _load_private_key() -> str | None:
    raw = settings.apple_mapkit_private_key.strip()
    path = settings.apple_mapkit_private_key_path.strip()
    if path:
        try:
            raw = Path(path).read_text().strip()
        except OSError as exc:
            log.warning("could not read Apple MapKit key file %s: %s", path, exc)
            return None
    if not raw:
        return None
    if "BEGIN" in raw:
        return raw.replace("\\n", "\n")
    # Base64 DER (.p8 contents): wrap as PEM.
    try:
        der = base64.b64decode(raw, validate=True)
        b64 = base64.b64encode(der).decode()
    except Exception:
        return None
    lines = "\n".join(b64[i : i + 64] for i in range(0, len(b64), 64))
    return f"-----BEGIN PRIVATE KEY-----\n{lines}\n-----END PRIVATE KEY-----\n"


def apple_maps_configured() -> bool:
    return bool(
        settings.apple_mapkit_key_id
        and settings.apple_mapkit_team_id
        and (settings.apple_mapkit_private_key.strip() or settings.apple_mapkit_private_key_path.strip())
    )


def create_mapkit_token() -> str | None:
    """Mint a MapKit JS token, or None when Apple Maps isn't configured."""
    if not apple_maps_configured():
        return None
    key = _load_private_key()
    if key is None:
        log.warning("Apple MapKit private key could not be loaded")
        return None
    now = int(time.time())
    try:
        return jwt.encode(
            {"iss": settings.apple_mapkit_team_id, "iat": now, "exp": now + 25 * 60},
            key,
            algorithm="ES256",
            headers={"kid": settings.apple_mapkit_key_id},
        )
    except Exception as exc:
        log.warning("failed to sign MapKit token: %s", exc)
        return None
