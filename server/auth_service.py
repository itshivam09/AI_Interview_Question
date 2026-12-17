import os
import hmac
import json
import time
import base64
import hashlib
import secrets
import smtplib
import requests
from email.message import EmailMessage
from typing import Optional, Dict, Any
from dotenv import dotenv_values

SERVER_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.abspath(os.path.join(SERVER_DIR, ".."))
ENV_PATH = os.path.join(ROOT_DIR, ".env")


def get_env_setting(name: str, default: str = "") -> str:
    """Read config value from root .env or environment variables."""
    env_vals = dotenv_values(ENV_PATH) if os.path.exists(ENV_PATH) else {}
    return str(env_vals.get(name) or os.environ.get(name) or default).strip("'\" ")


def _get_jwt_secret() -> str:
    return get_env_setting("AUTH_SECRET_KEY", "interviewiq-dev-secret-change-in-prod")


def hash_password(password: str) -> str:
    """Hash password with PBKDF2-HMAC-SHA256 and random 16-byte salt."""
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"{salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify plaintext password against stored PBKDF2 hash."""
    if not stored_hash or "$" not in stored_hash:
        return False
    salt, expected_hex = stored_hash.split("$", 1)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return hmac.compare_digest(dk.hex(), expected_hex)


def hash_otp(phone: str, otp: str) -> str:
    """Hash OTP bound to normalized phone and secret."""
    msg = f"{phone.strip()}:{otp.strip()}:{_get_jwt_secret()}".encode("utf-8")
    return hashlib.sha256(msg).hexdigest()


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    pad = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + pad)


def create_access_token(user_id: int, expires_seconds: int = 7 * 24 * 3600) -> str:
    """Issue a signed HS256 JWT token for the authenticated user."""
    header = _b64url_encode(json.dumps({"alg": "HS256", "typ": "JWT"}).encode("utf-8"))
    payload = _b64url_encode(json.dumps({
        "sub": str(user_id),
        "exp": int(time.time()) + expires_seconds,
    }).encode("utf-8"))
    signing_input = f"{header}.{payload}".encode("ascii")
    sig = hmac.new(_get_jwt_secret().encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{header}.{payload}.{_b64url_encode(sig)}"


def decode_access_token(token: str) -> Optional[int]:
    """Validate HS256 JWT signature & expiration and return user_id."""
    try:
        parts = token.split(".")
        if len(parts) != 3:
            return None
        header_b64, payload_b64, sig_b64 = parts
        signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
        expected_sig = hmac.new(_get_jwt_secret().encode("utf-8"), signing_input, hashlib.sha256).digest()
        if not hmac.compare_digest(expected_sig, _b64url_decode(sig_b64)):
            return None
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return int(payload["sub"])
    except Exception:
        return None


def send_mobile_otp_sms(phone: str, otp: str) -> str:
    """Send SMS via Fast2SMS or Twilio if configured; otherwise fall back to dev mode."""
    fast2sms_key = get_env_setting("FAST2SMS_API_KEY")
    if fast2sms_key:
        try:
            digits = "".join(ch for ch in phone if ch.isdigit())[-10:]
            res = requests.post(
                "https://www.fast2sms.com/dev/bulkV2",
                headers={"authorization": fast2sms_key},
                json={"route": "otp", "variables_values": otp, "numbers": digits},
                timeout=8,
            )
            if res.ok:
                return "sms"
        except Exception:
            pass

    tw_sid = get_env_setting("TWILIO_ACCOUNT_SID")
    tw_tok = get_env_setting("TWILIO_AUTH_TOKEN")
    tw_from = get_env_setting("TWILIO_PHONE_NUMBER")
    if tw_sid and tw_tok and tw_from:
        try:
            res = requests.post(
                f"https://api.twilio.com/2010-04-01/Accounts/{tw_sid}/Messages.json",
                auth=(tw_sid, tw_tok),
                data={"From": tw_from, "To": phone, "Body": f"Your InterviewIQ OTP is: {otp} (valid for 5 mins)"},
                timeout=8,
            )
            if res.ok:
                return "sms"
        except Exception:
            pass

    print(f"[DEV OTP] Phone={phone} | OTP={otp}")
    return "dev"


def send_email_otp(email: str, otp: str) -> str:
    """Send 6-digit OTP to user's email via SMTP (Gmail App Password); fallback to dev mode if unconfigured."""
    smtp_email = get_env_setting("SMTP_EMAIL")
    smtp_password = get_env_setting("SMTP_APP_PASSWORD").replace(" ", "")
    smtp_host = get_env_setting("SMTP_HOST", "smtp.gmail.com")
    smtp_port = int(get_env_setting("SMTP_PORT", "587") or 587)

    if smtp_email and smtp_password:
        try:
            msg = EmailMessage()
            msg["Subject"] = f"Your InterviewIQ Verification Code: {otp}"
            msg["From"] = f"InterviewIQ <{smtp_email}>"
            msg["To"] = email
            msg.set_content(
                f"Hello,\n\nYour InterviewIQ one-time verification code is: {otp}\n\n"
                "This code expires in 5 minutes. If you did not request this, you can safely ignore this email."
            )
            msg.add_alternative(
                f"""
                <div style="font-family:Inter,Arial,sans-serif;max-width:460px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
                  <h2 style="margin:0 0 12px;color:#0f172a;">InterviewIQ Verification Code</h2>
                  <p style="color:#475569;font-size:14px;line-height:1.6;">Use the 6-digit code below to sign in. This code expires in <strong>5 minutes</strong>.</p>
                  <div style="margin:20px 0;padding:14px;background:#eef2ff;border:1px solid #c7d2fe;border-radius:8px;text-align:center;font-size:28px;font-weight:700;letter-spacing:6px;color:#4338ca;">{otp}</div>
                  <p style="color:#64748b;font-size:12px;">If you did not request this code, you can safely ignore this email.</p>
                </div>
                """,
                subtype="html",
            )
            with smtplib.SMTP(smtp_host, smtp_port, timeout=10) as server:
                server.starttls()
                server.login(smtp_email, smtp_password)
                server.send_message(msg)
            return "email"
        except Exception as err:
            print(f"[EMAIL OTP ERROR] {err}")
            raise RuntimeError(f"Failed to send email OTP: {err}")

    print(f"[DEV OTP] Email={email} | OTP={otp}")
    return "dev"


def verify_google_id_token(credential: str) -> Dict[str, Any]:
    """Verify Google Identity Services ID token against configured GOOGLE_CLIENT_ID."""
    client_id = get_env_setting("GOOGLE_CLIENT_ID")
    if not client_id:
        raise ValueError("GOOGLE_CLIENT_ID is not configured on the server.")
    res = requests.get(
        "https://oauth2.googleapis.com/tokeninfo",
        params={"id_token": credential},
        timeout=8,
    )
    if not res.ok:
        raise ValueError("Invalid Google token.")
    data = res.json()
    if data.get("aud") != client_id:
        raise ValueError("Google token audience mismatch.")
    return {
        "sub": data.get("sub"),
        "email": data.get("email"),
        "name": data.get("name") or (data.get("email", "").split("@")[0]),
    }
