import pytest


@pytest.fixture()
def restore_map_settings():
    from src.config import settings

    saved = (
        settings.map_provider,
        settings.mapquest_api_key,
        settings.google_maps_api_key,
        settings.apple_mapkit_key_id,
        settings.apple_mapkit_team_id,
        settings.apple_mapkit_private_key,
        settings.apple_mapkit_private_key_path,
    )
    yield settings
    (
        settings.map_provider,
        settings.mapquest_api_key,
        settings.google_maps_api_key,
        settings.apple_mapkit_key_id,
        settings.apple_mapkit_team_id,
        settings.apple_mapkit_private_key,
        settings.apple_mapkit_private_key_path,
    ) = saved


def test_default_map_config_is_osm(client, restore_map_settings):
    settings = restore_map_settings
    settings.map_provider = "osm"
    body = client.get("/api/config/maps").json()
    assert body["provider"] == "osm"
    assert body["google_maps_api_key"] == ""
    assert body["apple_token"] == ""


def test_mapquest_provider_requires_key(client, restore_map_settings):
    settings = restore_map_settings
    settings.map_provider = "mapquest"
    settings.mapquest_api_key = ""
    assert client.get("/api/config/maps").json()["provider"] == "osm"  # fallback
    settings.mapquest_api_key = "mq-key"
    body = client.get("/api/config/maps").json()
    assert body["provider"] == "mapquest" and body["mapquest_api_key"] == "mq-key"


def test_google_provider_requires_key(client, restore_map_settings):
    settings = restore_map_settings
    settings.map_provider = "google"
    settings.google_maps_api_key = ""
    assert client.get("/api/config/maps").json()["provider"] == "osm"
    settings.google_maps_api_key = "g-key"
    body = client.get("/api/config/maps").json()
    assert body["provider"] == "google" and body["google_maps_api_key"] == "g-key"


def test_apple_provider_signs_mapkit_token(client, restore_map_settings):
    crypto = pytest.importorskip("cryptography")
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.serialization import (
        Encoding,
        NoEncryption,
        PrivateFormat,
    )

    import jwt as pyjwt

    key = ec.generate_private_key(ec.SECP256R1())
    pem_text = key.private_bytes(
        Encoding.PEM, PrivateFormat.PKCS8, NoEncryption()
    ).decode()

    settings = restore_map_settings
    settings.map_provider = "apple"
    settings.apple_mapkit_key_id = "KEYID12345"
    settings.apple_mapkit_team_id = "TEAM123456"
    settings.apple_mapkit_private_key = pem_text
    settings.apple_mapkit_private_key_path = ""

    body = client.get("/api/config/maps").json()
    assert body["provider"] == "apple"
    token = body["apple_token"]
    assert token

    header = pyjwt.get_unverified_header(token)
    assert header["alg"] == "ES256" and header["kid"] == "KEYID12345"
    payload = pyjwt.decode(
        token,
        key.public_key(),
        algorithms=["ES256"],
        issuer="TEAM123456",
        options={"require": ["exp", "iss"]},
    )
    assert payload["exp"] > payload["iat"]


def test_apple_without_key_falls_back_to_osm(client, restore_map_settings):
    settings = restore_map_settings
    settings.map_provider = "apple"
    settings.apple_mapkit_key_id = ""
    settings.apple_mapkit_team_id = ""
    settings.apple_mapkit_private_key = ""
    settings.apple_mapkit_private_key_path = ""
    assert client.get("/api/config/maps").json()["provider"] == "osm"
