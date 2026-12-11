"""Shared test setup: import path plus a fake Anthropic client.

No test ever makes a live Anthropic call; the fake returns canned text
(or raises) in the same shape the real SDK returns.
"""

import json
import os
import sys
from types import SimpleNamespace

# Make classifier.py / server.py / the generated stubs importable.
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

GOOD_RESULT = {
    "theme": "performance",
    "sentiment": "negative",
    "feedback_type": "bug",
    "ai_summary": "The dashboard takes 30 seconds to load.",
    "ai_reasoning": "Slow loading is a performance bug report.",
    "ai_confidence": "high",
}

GOOD_INPUT = {
    "raw_text": "The dashboard takes 30 seconds to load, it is unusable.",
    "customer_name": "Acme Corp",
    "customer_segment": "enterprise",
    "source": "intercom",
}


class FakeMessages:
    def __init__(self, text=None, error=None):
        self._text = text
        self._error = error
        self.calls = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        if self._error is not None:
            raise self._error
        block = SimpleNamespace(type="text", text=self._text)
        return SimpleNamespace(content=[block])


class FakeAnthropic:
    """Drop-in stand-in for anthropic.Anthropic with canned replies."""

    def __init__(self, result=None, text=None, error=None):
        if text is None and error is None:
            text = json.dumps(result if result is not None else GOOD_RESULT)
        self.messages = FakeMessages(text=text, error=error)
