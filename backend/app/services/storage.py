import json
import uuid

import boto3
from botocore.client import Config
from botocore.exceptions import ClientError

from app.core.config import settings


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


def _upload_image_object(file_bytes: bytes, content_type: str, key: str) -> str:
    """Upload image bytes to MinIO under the configured bucket and return the public URL."""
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
    """Upload product image bytes to MinIO and return the public URL."""
    key = f"products/{uuid.uuid4().hex}.{extension}"
    return _upload_image_object(file_bytes, content_type, key)


def upload_user_avatar(user_id: int, file_bytes: bytes, content_type: str, extension: str) -> str:
    """Upload user profile photo bytes to MinIO and return the public URL."""
    key = f"avatars/{user_id}/{uuid.uuid4().hex}.{extension}"
    return _upload_image_object(file_bytes, content_type, key)


def delete_minio_object_by_url(url: str | None) -> None:
    """Best-effort deletion of a MinIO object referenced by its public URL."""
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
