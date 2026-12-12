import httpx

from app.core.config import settings


def send_telegram_promo(caption: str, image_url: str | None = None) -> dict:
    """Send a promotional post to the configured Telegram channel via Bot API."""
    if not settings.TELEGRAM_BOT_TOKEN or not settings.TELEGRAM_CHANNEL_ID:
        return {
            "sent": False,
            "detail": "TELEGRAM_BOT_TOKEN atau TELEGRAM_CHANNEL_ID belum dikonfigurasi.",
        }

    base_url = f"https://api.telegram.org/bot{settings.TELEGRAM_BOT_TOKEN}"
    with httpx.Client(timeout=15.0) as client:
        if image_url:
            resp = client.post(
                f"{base_url}/sendPhoto",
                json={
                    "chat_id": settings.TELEGRAM_CHANNEL_ID,
                    "photo": image_url,
                    "caption": caption,
                },
            )
        else:
            resp = client.post(
                f"{base_url}/sendMessage",
                json={
                    "chat_id": settings.TELEGRAM_CHANNEL_ID,
                    "text": caption,
                },
            )
    if resp.status_code >= 400:
        return {"sent": False, "detail": resp.text}
    return {"sent": True, "telegram_response": resp.json().get("result", {}).get("message_id")}
