import logging
import smtplib
from email.message import EmailMessage

from app.core.config import settings

logger = logging.getLogger(__name__)


def send_otp_email(to_email: str, code: str, purpose: str = "login") -> bool:
    """Send a 6-digit OTP email via Mailtrap/SMTP. Falls back to server log if SMTP is unconfigured."""
    action_label = "pendaftaran akun" if purpose == "register" else "masuk ke akun"
    subject = f"Kode Verifikasi Pranatara: {code}"

    plain_body = (
        f"Halo,\n\n"
        f"Berikut kode OTP 6 digit untuk {action_label} Pranatara Anda:\n\n"
        f"    {code}\n\n"
        f"Kode ini berlaku selama {settings.OTP_EXPIRE_MINUTES} menit. "
        f"Jangan bagikan kode ini kepada siapa pun.\n\n"
        f"Tim Pranatara"
    )

    html_body = f"""
    <div style="font-family:Poppins,Arial,sans-serif;background:#fdf6e3;padding:32px;color:#073642;">
      <div style="max-width:460px;margin:0 auto;background:#fefbf3;border:1px solid #dcd4be;border-radius:8px;padding:28px;">
        <p style="font-size:14px;font-weight:600;color:#b54012;margin:0 0 8px;">PRANATARA</p>
        <h2 style="font-size:20px;margin:0 0 12px;">Kode Verifikasi Email</h2>
        <p style="font-size:14px;color:#586e75;line-height:1.6;margin:0 0 20px;">
          Gunakan kode 6 digit berikut untuk menyelesaikan {action_label} Anda:
        </p>
        <div style="background:#eee8d5;border:1px solid #dcd4be;border-radius:6px;padding:16px;text-align:center;font-size:28px;font-weight:700;letter-spacing:8px;color:#073642;">
          {code}
        </div>
        <p style="font-size:12px;color:#586e75;margin:20px 0 0;">
          Kode berlaku selama {settings.OTP_EXPIRE_MINUTES} menit. Abaikan email ini jika Anda tidak merasa meminta kode.
        </p>
      </div>
    </div>
    """

    if not settings.SMTP_HOST:
        logger.warning("[DEV OTP] SMTP_HOST belum diatur. OTP untuk %s (%s): %s", to_email, purpose, code)
        print(f"[DEV OTP] Email={to_email} | Purpose={purpose} | Code={code}")
        return False

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = settings.SMTP_FROM_EMAIL
    msg["To"] = to_email
    msg.set_content(plain_body)
    msg.add_alternative(html_body, subtype="html")

    with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15) as server:
        if settings.SMTP_USE_TLS:
            server.starttls()
        if settings.SMTP_USER and settings.SMTP_PASS:
            server.login(settings.SMTP_USER, settings.SMTP_PASS)
        server.send_message(msg)

    return True
