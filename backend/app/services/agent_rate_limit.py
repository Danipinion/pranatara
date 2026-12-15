from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
import threading
import time

from fastapi import HTTPException, Request, status

WIB_TZ = timezone(timedelta(hours=7))

PUBLIC_CHAT_MAX_PER_MINUTE = 5
PUBLIC_CHAT_MAX_PER_HOUR = 15
PUBLIC_CHAT_MAX_PER_DAY_PLATFORM = 3


class PublicChatRateLimiter:
    """Thread-safe per-(slug, client_ip) sliding-window & daily platform-mode rate limiter."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._timestamps: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self._daily_platform_counts: dict[tuple[str, str, str], int] = defaultdict(int)

    def _today_wib(self) -> str:
        return datetime.now(timezone.utc).astimezone(WIB_TZ).strftime("%Y-%m-%d")

    def check_and_record(
        self,
        *,
        slug: str,
        client_ip: str,
        is_platform_mode: bool,
    ) -> None:
        now_ts = time.time()
        key = (slug.strip().lower(), client_ip or "unknown")
        today_wib = self._today_wib()
        daily_key = (key[0], key[1], today_wib)

        with self._lock:
            dq = self._timestamps[key]
            hour_cutoff = now_ts - 3600.0
            while dq and dq[0] < hour_cutoff:
                dq.popleft()

            minute_cutoff = now_ts - 60.0
            minute_count = sum(1 for ts in dq if ts >= minute_cutoff)
            if minute_count >= PUBLIC_CHAT_MAX_PER_MINUTE:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Anda mengirim pertanyaan terlalu cepat. Silakan tunggu sebentar atau hubungi WhatsApp toko.",
                )

            if len(dq) >= PUBLIC_CHAT_MAX_PER_HOUR:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Batas pertanyaan asisten toko per jam sudah tercapai. Silakan hubungi WhatsApp toko.",
                )

            if is_platform_mode:
                # Prune stale date entries occasionally
                if len(self._daily_platform_counts) > 2000:
                    stale = [k for k in self._daily_platform_counts if k[2] != today_wib]
                    for k in stale:
                        del self._daily_platform_counts[k]

                if self._daily_platform_counts[daily_key] >= PUBLIC_CHAT_MAX_PER_DAY_PLATFORM:
                    raise HTTPException(
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        detail=(
                            "Batas pertanyaan asisten otomatis untuk perangkat Anda hari ini sudah tercapai "
                            "(maksimal 3 pertanyaan/hari). Silakan hubungi WhatsApp toko."
                        ),
                    )
                self._daily_platform_counts[daily_key] += 1

            dq.append(now_ts)

    def reset(self) -> None:
        with self._lock:
            self._timestamps.clear()
            self._daily_platform_counts.clear()


public_chat_rate_limiter = PublicChatRateLimiter()


def extract_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first_hop = forwarded.split(",", 1)[0].strip()
        if first_hop:
            return first_hop[:64]
    real_ip = request.headers.get("x-real-ip")
    if real_ip and real_ip.strip():
        return real_ip.strip()[:64]
    if request.client and request.client.host:
        return str(request.client.host)[:64]
    return "unknown"
