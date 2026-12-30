"""Object storage for submission photos.

Uses any S3-compatible backend via boto3 when S3_BUCKET is configured
(RustFS locally via docker-compose, AWS S3 / MinIO / etc. externally by
setting S3_* env vars). Falls back to local disk when no bucket is set.
"""

import logging
from pathlib import Path

from .config import settings

log = logging.getLogger(__name__)


class Storage:
    def __init__(self):
        self._client = None

    @property
    def configured(self) -> bool:
        return bool(settings.s3_bucket)

    def _s3(self):
        if self._client is None:
            import boto3
            from botocore.config import Config

            kwargs = {"region_name": settings.s3_region}
            if settings.s3_endpoint_url:
                kwargs["endpoint_url"] = settings.s3_endpoint_url
            if settings.s3_access_key_id:
                kwargs["aws_access_key_id"] = settings.s3_access_key_id
            if settings.s3_secret_access_key:
                kwargs["aws_secret_access_key"] = settings.s3_secret_access_key
            self._client = boto3.client("s3", config=Config(signature_version="s3v4"), **kwargs)
        return self._client

    def ensure_bucket(self) -> None:
        if not self.configured:
            Path(settings.uploads_dir).mkdir(parents=True, exist_ok=True)
            return
        client = self._s3()
        try:
            client.head_bucket(Bucket=settings.s3_bucket)
        except Exception:
            try:
                if settings.s3_region == "us-east-1":
                    client.create_bucket(Bucket=settings.s3_bucket)
                else:
                    client.create_bucket(
                        Bucket=settings.s3_bucket,
                        CreateBucketConfiguration={"LocationConstraint": settings.s3_region},
                    )
                log.info("created bucket %s", settings.s3_bucket)
            except Exception as exc:  # pragma: no cover - ops path
                log.warning("could not ensure bucket %s: %s", settings.s3_bucket, exc)

    def put(self, key: str, data: bytes, content_type: str) -> str:
        if self.configured:
            self._s3().put_object(
                Bucket=settings.s3_bucket, Key=key, Body=data, ContentType=content_type
            )
        else:
            path = Path(settings.uploads_dir) / key
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        return key

    def get(self, key: str) -> bytes:
        if self.configured:
            obj = self._s3().get_object(Bucket=settings.s3_bucket, Key=key)
            return obj["Body"].read()
        return (Path(settings.uploads_dir) / key).read_bytes()

    def delete(self, key: str) -> None:
        try:
            if self.configured:
                self._s3().delete_object(Bucket=settings.s3_bucket, Key=key)
            else:
                (Path(settings.uploads_dir) / key).unlink(missing_ok=True)
        except Exception as exc:  # pragma: no cover
            log.warning("delete %s failed: %s", key, exc)

    def url(self, key: str) -> str:
        """Direct URL when a public base is configured; '' means 'stream via API'."""
        if settings.s3_public_url:
            return f"{settings.s3_public_url.rstrip('/')}/{key}"
        return ""


storage = Storage()
