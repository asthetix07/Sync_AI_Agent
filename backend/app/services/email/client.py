"""
Email service — sends transactional welcome and feedback/suggestion emails via Resend.

Uses:
  - Resend Python SDK for welcome emails on first signup.
  - Resend HTTP API (httpx) with idempotency keys for user feedback/suggestion emails.

All sender configuration and HTML/text email templates live together in this module.
"""

import base64
import hashlib
import json
from html import escape
from pathlib import Path

import httpx
import resend

from app.config import get_settings
from app.utils.logger import logger

FROM_EMAIL = "Sync AI <welcome@sync-ai.live>"
FEEDBACK_FROM_EMAIL = "Sync AI <suggestion@sync-ai.live>"
FEEDBACK_TO_EMAILS = ["am7348654@gmail.com"]
RESEND_EMAILS_URL = "https://api.resend.com/emails"

# Load and base64-encode the logo safely once at import time
_LOGO_PATH = Path(__file__).parent / "icons8-ai.jpg"
_LOGO_B64 = ""
try:
    if _LOGO_PATH.is_file():
        _LOGO_B64 = base64.b64encode(_LOGO_PATH.read_bytes()).decode()
except Exception as e:
    logger.warning(f"Could not load email logo image: {e}")


# ── Email Senders ─────────────────────────────────────────


def send_welcome_email(to_email: str, user_name: str | None = None) -> None:
    """Send a welcome email to a newly registered user.

    Args:
        to_email: The recipient's email address (from Google OAuth).
        user_name: The user's display name (optional).
    """
    settings = get_settings()

    if not settings.resend_api_key:
        logger.warning("RESEND_API_KEY not configured — skipping welcome email")
        return

    resend.api_key = settings.resend_api_key
    display_name = escape(user_name) if user_name else "there"

    try:
        attachments = []
        if _LOGO_B64:
            attachments.append(
                {
                    "filename": "logo.jpg",
                    "content": _LOGO_B64,
                    "content_type": "image/jpeg",
                    "content_id": "sync-ai-logo",
                }
            )

        params: resend.Emails.SendParams = {
            "from": FROM_EMAIL,
            "to": [to_email],
            "subject": "Welcome to Sync AI! 🚀",
            "html": _build_welcome_html(display_name),
        }
        if attachments:
            params["attachments"] = attachments

        email_response = resend.Emails.send(params)
        logger.info(
            f"Welcome email sent to {to_email} — "
            f"Resend ID: {email_response.get('id', 'unknown')}"
        )
    except Exception as e:
        # Don't let email failures break the auth flow
        logger.error(f"Failed to send welcome email to {to_email}: {e}")


async def send_feedback_email(
    user_id: str,
    username: str,
    query: str,
    response: str,
    suggestion: str,
) -> None:
    """Send a user's selected Q&A exchange and improvement suggestion.

    Retrying the same submission is idempotent via SHA-256 Idempotency-Key.
    """
    name = " ".join(username.split()) or "Sync AI user"
    subject = f"{name} has suggested some improvements"
    idempotency_key = hashlib.sha256(
        json.dumps([user_id, subject, query, response, suggestion]).encode()
    ).hexdigest()

    async with httpx.AsyncClient(timeout=httpx.Timeout(20, connect=5)) as client:
        result = await client.post(
            RESEND_EMAILS_URL,
            headers={
                "Authorization": f"Bearer {get_settings().resend_api_key}",
                "Idempotency-Key": idempotency_key,
            },
            json={
                "from": FEEDBACK_FROM_EMAIL,
                "to": FEEDBACK_TO_EMAILS,
                "subject": subject,
                "html": _build_feedback_html(name, suggestion, query, response),
                "text": _build_feedback_text(name, suggestion, query, response),
            },
        )
        result.raise_for_status()


# ── Email Templates ───────────────────────────────────────


def _build_welcome_html(name: str) -> str:
    """Build the styled HTML welcome email for newly signed-up users."""
    return f"""\
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin:0; padding:0; background-color:#f4f4f5; font-family:'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5; padding:40px 20px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background-color:#ffffff; border-radius:12px; overflow:hidden; border:1px solid #e4e4e7;">
          <!-- Logo -->
          <tr>
            <td style="padding:36px 40px 0; text-align:center;">
              <img src="cid:sync-ai-logo" alt="Sync AI" width="48" height="48" style="display:inline-block; width:48px; height:48px;" />
            </td>
          </tr>

          <!-- Header -->
          <tr>
            <td style="padding:16px 40px 20px; text-align:center;">
              <h1 style="margin:0; font-size:28px; font-weight:700; color:#18181b; letter-spacing:-0.5px;">
                Welcome to <span style="background:linear-gradient(135deg,#6366f1,#8b5cf6);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;">Sync AI</span>
              </h1>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:10px 40px 30px;">
              <p style="margin:0 0 20px; font-size:16px; line-height:1.6; color:#3f3f46;">
                Hey {name} 👋
              </p>
              <p style="margin:0 0 20px; font-size:16px; line-height:1.6; color:#3f3f46;">
                Thanks for signing up! We're excited to have you on board.
                Sync AI is your intelligent assistant — ready to help you with conversations, document analysis, and so much more.
              </p>
              <p style="margin:0 0 30px; font-size:16px; line-height:1.6; color:#3f3f46;">
                Here's what you can do right away:
              </p>

              <!-- Feature list -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="padding:12px 16px; background-color:#eef2ff; border-radius:8px; margin-bottom:8px;">
                    <p style="margin:0; font-size:14px; color:#4338ca;">💬 &nbsp;Start a conversation with Sync AI</p>
                  </td>
                </tr>
                <tr><td style="height:8px;"></td></tr>
                <tr>
                  <td style="padding:12px 16px; background-color:#eef2ff; border-radius:8px;">
                    <p style="margin:0; font-size:14px; color:#4338ca;">📄 &nbsp;Upload documents for instant analysis</p>
                  </td>
                </tr>
                <tr><td style="height:8px;"></td></tr>
                <tr>
                  <td style="padding:12px 16px; background-color:#eef2ff; border-radius:8px;">
                    <p style="margin:0; font-size:14px; color:#4338ca;">🔍 &nbsp;Search the web with AI-powered results</p>
                  </td>
                </tr>
              </table>

              <!-- CTA Button -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:30px;">
                <tr>
                  <td align="center">
                    <a href="https://sync-ai.live" target="_blank"
                       style="display:inline-block; padding:14px 32px; background:linear-gradient(135deg,#6366f1,#8b5cf6); color:#ffffff; text-decoration:none; font-size:16px; font-weight:600; border-radius:8px; letter-spacing:0.3px;">
                      Get Started →
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:20px 40px 30px; border-top:1px solid #e4e4e7; text-align:center;">
              <p style="margin:0; font-size:13px; color:#71717a;">
                © 2026 Sync AI · All rights reserved
              </p>
              <p style="margin:8px 0 0; font-size:12px; color:#a1a1aa;">
                You're receiving this because you signed up for Sync AI.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


def _build_feedback_html(
    name: str,
    suggestion: str,
    query: str,
    response: str,
) -> str:
    """Build the styled HTML feedback/suggestion email containing the selected Q&A."""
    sections = "".join(
        f'<h2 style="margin:20px 0 8px;font-size:15px;color:#403884">{label}</h2>'
        f'<p style="margin:0;white-space:pre-wrap;overflow-wrap:anywhere;color:#242331">{escape(value)}</p>'
        for label, value in (("Query", query), ("Response", response))
    )
    return f"""\
<!doctype html>
<html lang="en">
<body style="margin:0;background:#f3f3f8;padding:24px;font-family:'Segoe UI',Roboto,Arial,sans-serif;">
  <main style="max-width:640px;margin:auto;background:#ffffff;padding:28px 32px;border-radius:12px;border:1px solid #e4e4e7;font:16px/1.55 'Segoe UI',Roboto,Arial,sans-serif;color:#242331;">
    <h1 style="margin:0 0 12px;font-size:22px;color:#18181b;">Sync AI feedback</h1>
    <p style="margin:0 0 16px;color:#3f3f46;">{escape(name)} suggested the following improvement.</p>
    <blockquote style="margin:16px 0;padding:12px 16px;background:#f8f7ff;border-left:3px solid #6254bd;border-radius:0 8px 8px 0;white-space:pre-wrap;overflow-wrap:anywhere;">{escape(suggestion)}</blockquote>
    {sections}
  </main>
</body>
</html>"""


def _build_feedback_text(
    name: str,
    suggestion: str,
    query: str,
    response: str,
) -> str:
    """Build the plain-text fallback for feedback/suggestion emails."""
    return f"{name} suggested: {suggestion}\n\nQuery\n{query}\n\nResponse\n{response}"
