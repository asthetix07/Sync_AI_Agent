"""User repository — CRUD helpers for Google OAuth user profiles, avatars, and voice preferences."""

import app.db.session as db_session
from app.config import settings
from app.db.models import User


def upsert_user_data(
    *,
    openid: str,
    name: str | None,
    email: str,
    profile_url: str | None,
) -> dict[str, str | None | bool]:
    """Insert or update a Google OAuth user row.

    Returns a dict with user data plus `is_new_user` (True on first signup).
    """
    with db_session.SessionLocal() as db:
        user = db.query(User).filter(User.openid == openid).first()
        is_new_user = user is None

        if is_new_user:
            user = User(
                openid=openid,
                name=name,
                email=email,
                profile_url=profile_url,
                voice=settings.default_voice,
            )
            db.add(user)
        else:
            user.name = name
            user.email = email
            # Only update profile_url from Google if user has no custom Cloudinary avatar
            if profile_url and (not user.profile_url or "cloudinary.com" not in user.profile_url):
                user.profile_url = profile_url

        db.commit()
        db.refresh(user)
        return {
            "openid": user.openid,
            "name": user.name,
            "email": user.email,
            "profile_url": user.profile_url,
            "voice": settings.resolve_voice(user.voice),
            "is_new_user": is_new_user,
        }


def get_user_by_openid(openid: str) -> dict | None:
    """Look up a user by their Google openid (sub claim)."""
    with db_session.SessionLocal() as db:
        user = db.query(User).filter(User.openid == openid).first()
        if user is None:
            return None
        return {
            "openid": user.openid,
            "name": user.name,
            "email": user.email,
            "profile_url": user.profile_url,
            "voice": settings.resolve_voice(user.voice),
        }


def get_user_voice(openid: str) -> str:
    """Use the model's default if the user's saved voice is no longer available."""
    with db_session.SessionLocal() as db:
        user = db.query(User).filter(User.openid == openid).first()
        return settings.resolve_voice(user.voice if user else None)


def update_user_voice(openid: str, voice: str) -> str:
    """Persist the user's preferred TTS voice in the users table."""
    with db_session.SessionLocal() as db:
        user = db.query(User).filter(User.openid == openid).first()
        if user is None:
            raise LookupError(f"User not found for openid '{openid}'")
        user.voice = voice
        db.commit()
        db.refresh(user)
        return user.voice


def save_user_profile_picture(
    *,
    openid: str,
    profile_url: str,
    public_id: str | None = None,
) -> dict[str, str | None]:
    """Upsert custom profile picture URL for a user."""
    with db_session.SessionLocal() as db:
        user = db.query(User).filter(User.openid == openid).first()
        if user is None:
            user = User(openid=openid, email="", name=None, profile_url=profile_url)
            db.add(user)
            db.flush()
        else:
            user.profile_url = profile_url
        db.commit()
        return {
            "openid": user.openid,
            "profile_url": user.profile_url,
            "public_id": public_id,
        }


def get_user_profile_picture(openid: str) -> str | None:
    """Fetch custom profile picture URL for a user."""
    with db_session.SessionLocal() as db:
        user = db.query(User).filter(User.openid == openid).first()
        if user and user.profile_url:
            return user.profile_url
        return None
