"""Cloudinary media storage service for user avatars."""

from app.services.cloudinary.client import (
    configure_cloudinary,
    is_cloudinary_configured,
    upload_avatar_image,
)

__all__ = [
    "configure_cloudinary",
    "is_cloudinary_configured",
    "upload_avatar_image",
]
