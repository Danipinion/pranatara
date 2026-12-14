import json
import uuid

import boto3
from botocore.client import Config
from botocore.exceptions import ClientError
from fastapi import HTTPException, UploadFile, status

from app.core.config import settings

ALLOWED_IMAGE_TYPES: dict[str, str] = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}
MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB


def _get_s3_client():
    return boto3.client(
        "s3",
        endpoint_url=settings.MINIO_ENDPOINT,
        aws_access_key_id=settings.MINIO_ACCESS_KEY,
        aws_secret_access_key=settings.MINIO_SECRET_KEY,
        config=Config(signature_version="s3v4"),
        region_name="us-east-1",
    )


def _ensure_public_bucket(client, bucket: str) -> None:
    try:
        client.head_bucket(Bucket=bucket)
    except ClientError:
        client.create_bucket(Bucket=bucket)
        policy = {
            "Version": "2012-10-17",
            "Statement": [
                {
                    "Effect": "Allow",
                    "Principal": {"AWS": ["*"]},
                    "Action": ["s3:GetObject"],
                    "Resource": [f"arn:aws:s3:::{bucket}/*"],
                }
            ],
        }
        client.put_bucket_policy(Bucket=bucket, Policy=json.dumps(policy))


async def validate_image_upload(
    file: UploadFile,
    label: str = "gambar",
) -> tuple[bytes, str, str]:
    """Validate uploaded JPG/PNG/WebP image size and return (bytes, content_type, ext)."""
    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Format {label} harus JPG, PNG, atau WebP.",
        )

    data = await file.read()
    if not data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File {label} tidak boleh kosong.",
        )
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Ukuran {label} maksimal 5 MB.",
        )

    return data, content_type, ALLOWED_IMAGE_TYPES[content_type]


def _upload_image_object(file_bytes: bytes, content_type: str, key: str) -> str:
    """Upload image bytes to storage bucket and return the public URL."""
    client = _get_s3_client()
    bucket = settings.MINIO_BUCKET
    _ensure_public_bucket(client, bucket)

    client.put_object(
        Bucket=bucket,
        Key=key,
        Body=file_bytes,
        ContentType=content_type,
    )
    base_url = settings.MINIO_PUBLIC_URL.rstrip("/")
    return f"{base_url}/{bucket}/{key}"


def upload_product_image(file_bytes: bytes, content_type: str, extension: str) -> str:
    """Upload product image bytes and return the public URL."""
    key = f"products/{uuid.uuid4().hex}.{extension}"
    return _upload_image_object(file_bytes, content_type, key)


def upload_user_avatar(user_id: int, file_bytes: bytes, content_type: str, extension: str) -> str:
    """Upload user profile photo bytes and return the public URL."""
    key = f"avatars/{user_id}/{uuid.uuid4().hex}.{extension}"
    return _upload_image_object(file_bytes, content_type, key)


def upload_store_logo(store_id: int, file_bytes: bytes, content_type: str, extension: str) -> str:
    """Upload store logo bytes and return the public URL."""
    key = f"stores/{store_id}/logo-{uuid.uuid4().hex}.{extension}"
    return _upload_image_object(file_bytes, content_type, key)


def upload_store_banner(store_id: int, file_bytes: bytes, content_type: str, extension: str) -> str:
    """Upload storefront hero banner image bytes and return the public URL."""
    key = f"stores/{store_id}/banner-{uuid.uuid4().hex}.{extension}"
    return _upload_image_object(file_bytes, content_type, key)


def delete_minio_object_by_url(url: str | None) -> None:
    """Best-effort deletion of a stored object referenced by its public URL."""
    if not url:
        return
    base_prefix = f"{settings.MINIO_PUBLIC_URL.rstrip('/')}/{settings.MINIO_BUCKET}/"
    if not url.startswith(base_prefix):
        return
    key = url[len(base_prefix):].lstrip("/")
    if not key:
        return
    try:
        client = _get_s3_client()
        client.delete_object(Bucket=settings.MINIO_BUCKET, Key=key)
    except Exception:
        # Ignore cleanup failures so profile updates never fail on stale URLs
        pass
