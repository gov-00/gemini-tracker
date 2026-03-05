#!/usr/bin/env python3
"""
Gemini API Chat with Live Usage Tracker

Example app demonstrating gemini_tracker_core. Chat with Gemini while
monitoring API usage. Run: python gemini_tracker.py
"""

import os
import sys
import time

from dotenv import load_dotenv

load_dotenv()

from google import genai

from gemini_tracker_core import UsageTracker, explain_rate_limit, parse_retry_after


def main() -> None:
    api_key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if not api_key:
        print("Set GEMINI_API_KEY or GOOGLE_API_KEY in your environment or .env.")
        sys.exit(1)

    client = genai.Client(api_key=api_key)
    model_name = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
    chat = client.chats.create(model=model_name)
    tracker = UsageTracker(model_name=model_name)

    print("\n" + tracker.format_stats())
    print("\nChat with Gemini. Commands: /quit, /stats\n")

    while True:
        try:
            user_input = input("You: ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\nBye.")
            break
        if not user_input:
            continue
        if user_input.lower() in ("/quit", "/exit", "/q"):
            print("Bye.")
            break
        if user_input.lower() == "/stats":
            print("\n" + tracker.format_stats() + "\n")
            continue

        while True:
            secs = tracker.seconds_until_reset()
            if secs is None or secs <= 0:
                break
            sys.stdout.write(f"\r  ⏳ Rate limited. Retry in {secs}s...   ")
            sys.stdout.flush()
            time.sleep(1)
        print()

        try:
            tracker.record_attempt()
            response = chat.send_message(user_input)
            text = getattr(response, "text", None) or "(no text)"
            tracker.record_success()
            print(f"\nGemini: {text}\n")
        except Exception as e:
            err_str = str(e)
            if "429" in err_str or "RESOURCE_EXHAUSTED" in err_str or "resource exhausted" in err_str.lower():
                retry = parse_retry_after(e)
                tracker.record_rate_limit(explain_rate_limit(e), retry_after=retry)
                print(f"\n⚠️  Rate limit: {tracker.last_rate_limit_msg}")
                print(f"   Countdown: {tracker.retry_after_seconds}s. Try again after it resets.\n")
            else:
                print(f"\nError: {e}\n")

        print(tracker.format_stats())
        print()


if __name__ == "__main__":
    main()
