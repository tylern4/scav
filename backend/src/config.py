from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://scav:scav@localhost:5432/scav"
    jwt_secret: str = "dev-secret-change-me"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60 * 24 * 30  # 30 days
    # Global setup code: anyone registering with it becomes a game master.
    # The first account on a fresh instance also becomes a GM.
    invite_code: str = ""

    # --- Object storage (S3-compatible; RustFS locally, any S3 externally) ---
    # Leave s3_bucket empty to fall back to local-disk storage (dev/tests).
    s3_bucket: str = ""
    s3_endpoint_url: str = ""  # e.g. http://rustfs:9000 ; empty = AWS default
    s3_region: str = "us-east-1"
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""
    # Optional public base URL (CDN / public bucket) used for photo URLs.
    s3_public_url: str = ""

    # --- Map provider: osm | mapquest | google | apple ---
    map_provider: str = "osm"
    mapquest_api_key: str = ""
    google_maps_api_key: str = ""
    apple_mapkit_key_id: str = ""
    apple_mapkit_team_id: str = ""
    # Apple .p8 private key as PEM text, base64 DER, or a file path below.
    apple_mapkit_private_key: str = ""
    apple_mapkit_private_key_path: str = ""
    uploads_dir: str = "/tmp/scav-uploads"


settings = Settings()
