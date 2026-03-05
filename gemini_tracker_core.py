"""
Gemini API Usage Tracker - Reusable core module.

Import this module into any Python project to track Gemini API usage:
- Calls this minute (RPM) and daily calls (RPD)
- Rate limit error count and explanation
- Countdown to retry when rate limited

No external dependencies beyond the standard library.
"""

import re
import time
from collections import deque
from datetime import datetime, timedelta, timezone

# Pacific offset for daily reset (Gemini RPD resets at midnight PT).
# Fixed UTC-8 (PST); no tzdata/ZoneInfo required.
PACIFIC = timezone(timedelta(hours=-8))


class UsageTracker:
    """Tracks Gemini API usage and rate limit state."""

    def __init__(self, model_name: str | None = None):
        self.model_name = model_name
        self.call_timestamps: deque[float] = deque()
        self.daily_timestamps: list[float] = []
        self.rate_limit_count = 0
        self.last_rate_limit_at: float | None = None
        self.last_rate_limit_msg = ""
        self.retry_after_seconds: int | None = None

    def record_attempt(self) -> None:
        """Record an API attempt (success or failure) for RPM/daily counts."""
        now = time.time()
        self.call_timestamps.append(now)
        self.daily_timestamps.append(now)
        self._prune_old()

    def record_success(self) -> None:
        self._prune_old()

    def record_rate_limit(self, msg: str = "", retry_after: int | None = None) -> None:
        now = time.time()
        self.rate_limit_count += 1
        self.last_rate_limit_at = now
        self.last_rate_limit_msg = msg or "Resource exhausted (quota exceeded)"
        self.retry_after_seconds = retry_after if retry_after is not None else 60
        self._prune_old()

    def _prune_old(self) -> None:
        now = time.time()
        while self.call_timestamps and now - self.call_timestamps[0] > 60:
            self.call_timestamps.popleft()
        today_start = datetime.now(PACIFIC).replace(
            hour=0, minute=0, second=0, microsecond=0
        ).timestamp()
        self.daily_timestamps = [t for t in self.daily_timestamps if t >= today_start]

    def calls_this_minute(self) -> int:
        self._prune_old()
        return len(self.call_timestamps)

    def daily_calls(self) -> int:
        self._prune_old()
        return len(self.daily_timestamps)

    def seconds_until_reset(self) -> int | None:
        if self.last_rate_limit_at is None or self.retry_after_seconds is None:
            return None
        elapsed = int(time.time() - self.last_rate_limit_at)
        remaining = self.retry_after_seconds - elapsed
        return max(0, remaining) if remaining > 0 else None

    def next_daily_reset_iso(self) -> str:
        now_pt = datetime.now(PACIFIC)
        tomorrow = now_pt.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
        return tomorrow.strftime("%Y-%m-%d %H:%M PT")

    def format_stats(self, width: int = 70) -> str:
        self._prune_old()
        rpm = self.calls_this_minute()
        daily = self.daily_calls()
        rl = self.rate_limit_count
        model = self.model_name or "(unknown)"
        lines = [
            "╭" + "─" * (width - 2) + "╮",
            "│  GEMINI USAGE TRACKER" + " " * (width - 24) + "│",
            "├" + "─" * (width - 2) + "┤",
            f"│  Model: {model}" + " " * (width - 11 - len(model)) + "│",
            f"│  Calls this minute: {rpm:>4}    Daily: {daily:>5}    Rate limit errors: {rl:>3}  │",
            "├" + "─" * (width - 2) + "┤",
        ]
        countdown = self.seconds_until_reset()
        if countdown is not None and countdown > 0:
            lines.append(f"│  ⏳ Countdown to retry: {countdown}s" + " " * (width - 30) + "│")
        else:
            reset_str = self.next_daily_reset_iso()
            lines.append(f"│  Daily resets at: {reset_str}" + " " * (width - 22 - len(reset_str)) + "│")
        if self.last_rate_limit_msg:
            lines.append("│  Last 429:" + " " * (width - 13) + "│")
            chunk_size = width - 6
            for i in range(0, len(self.last_rate_limit_msg), chunk_size):
                chunk = self.last_rate_limit_msg[i : i + chunk_size]
                pad = width - 4 - len(chunk)
                lines.append(f"│  {chunk}" + (" " * pad if pad > 0 else "") + "│")
        lines.append("╰" + "─" * (width - 2) + "╯")
        return "\n".join(lines)


def parse_retry_after(err: Exception) -> int | None:
    """Extract retry-after seconds from API error if present."""
    msg = str(err).lower()
    m = re.search(r"retry[_\s]?(?:after|in)[_\s]*(\d+)\s*(?:s|sec|second)", msg)
    if m:
        return int(m.group(1))
    m = re.search(r"(\d+)\s*s(?:ec(?:ond)?s?)?\s*(?:until|before)", msg)
    if m:
        return int(m.group(1))
    if hasattr(err, "details") and err.details:
        for d in getattr(err.details, "__iter__", lambda: [])() or []:
            if hasattr(d, "retry_delay"):
                secs = getattr(d.retry_delay, "seconds", None) or getattr(d.retry_delay, "seconds", 60)
                return int(secs)
    return None


def explain_rate_limit(err: Exception) -> str:
    """Produce a user-friendly explanation of the rate limit error."""
    msg = str(err)
    if "429" in msg or "RESOURCE_EXHAUSTED" in msg or "resource exhausted" in msg.lower():
        parts = ["Rate limit hit (429 RESOURCE_EXHAUSTED)."]
        if "per minute" in msg.lower() or "rpm" in msg.lower():
            parts.append("You exceeded requests per minute (RPM). Wait ~60s and retry.")
        elif "per day" in msg.lower() or "rpd" in msg.lower():
            parts.append("You exceeded requests per day (RPD). Resets at midnight Pacific.")
        elif "token" in msg.lower() or "tpm" in msg.lower():
            parts.append("You exceeded tokens per minute (TPM). Wait ~60s and retry.")
        else:
            parts.append("Wait before sending more requests.")
        return " ".join(parts)
    return msg
