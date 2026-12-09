"""Domain repository functions for database persistence."""

from app.db.repositories.documents import record_document
from app.db.repositories.sessions import (
    delete_session_all_tables,
    delete_session_record,
    get_pdf_passage,
    get_user_sessions,
    register_session_owner,
    session_has_documents,
    verify_session_owner,
)
from app.db.repositories.users import (
    get_user_by_openid,
    get_user_profile_picture,
    get_user_voice,
    save_user_profile_picture,
    update_user_voice,
    upsert_user_data,
)

__all__ = [
    "delete_session_all_tables",
    "delete_session_record",
    "get_pdf_passage",
    "get_user_by_openid",
    "get_user_profile_picture",
    "get_user_sessions",
    "get_user_voice",
    "record_document",
    "register_session_owner",
    "save_user_profile_picture",
    "session_has_documents",
    "update_user_voice",
    "upsert_user_data",
    "verify_session_owner",
]
