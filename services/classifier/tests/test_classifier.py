"""Unit tests for classifier.classify() using a fake Anthropic client."""

import json

import pytest

from classifier import (
    MAX_TOKENS,
    MODEL,
    SYSTEM_PROMPT,
    MissingApiKeyError,
    ParseError,
    UpstreamError,
    ValidationError,
    build_user_prompt,
    classify,
)
from conftest import GOOD_INPUT, GOOD_RESULT, FakeAnthropic


def test_happy_path_returns_six_fields():
    client = FakeAnthropic()
    result = classify(**GOOD_INPUT, client=client)
    assert result == GOOD_RESULT


def test_call_mirrors_nextjs_route():
    # Same model, token cap, system prompt, and prompt body as lib/anthropic.ts.
    client = FakeAnthropic()
    classify(**GOOD_INPUT, client=client)
    (call,) = client.messages.calls
    assert call["model"] == MODEL == "claude-sonnet-4-6"
    assert call["max_tokens"] == MAX_TOKENS == 800
    assert call["system"] == SYSTEM_PROMPT
    assert call["messages"] == [
        {"role": "user", "content": build_user_prompt(**GOOD_INPUT)}
    ]
    assert GOOD_INPUT["raw_text"] in call["messages"][0]["content"]


def test_fenced_json_is_accepted():
    text = "```json\n" + json.dumps(GOOD_RESULT) + "\n```"
    result = classify(**GOOD_INPUT, client=FakeAnthropic(text=text))
    assert result == GOOD_RESULT


def test_missing_field_raises_parse_error():
    incomplete = {k: v for k, v in GOOD_RESULT.items() if k != "ai_summary"}
    with pytest.raises(ParseError):
        classify(**GOOD_INPUT, client=FakeAnthropic(result=incomplete))


@pytest.mark.parametrize(
    "field,bad_value",
    [
        ("theme", "speed"),
        ("sentiment", "angry"),
        ("feedback_type", "complaint"),
        ("ai_confidence", "certain"),
    ],
)
def test_invalid_enum_raises_parse_error(field, bad_value):
    bad = {**GOOD_RESULT, field: bad_value}
    with pytest.raises(ParseError):
        classify(**GOOD_INPUT, client=FakeAnthropic(result=bad))


def test_non_json_reply_raises_parse_error():
    with pytest.raises(ParseError):
        classify(**GOOD_INPUT, client=FakeAnthropic(text="Sure! Here you go."))


@pytest.mark.parametrize("field", list(GOOD_INPUT))
@pytest.mark.parametrize("bad_value", ["", "   "])
def test_empty_input_raises_validation_error(field, bad_value):
    bad_input = {**GOOD_INPUT, field: bad_value}
    client = FakeAnthropic()
    with pytest.raises(ValidationError):
        classify(**bad_input, client=client)
    # Validation happens before any upstream call.
    assert client.messages.calls == []


def test_anthropic_exception_becomes_upstream_error():
    client = FakeAnthropic(error=RuntimeError("connection reset, key=SECRETVALUE"))
    with pytest.raises(UpstreamError) as excinfo:
        classify(**GOOD_INPUT, client=client)
    # The upstream detail (and anything key-shaped) must not leak.
    assert "SECRETVALUE" not in str(excinfo.value)


def test_missing_api_key_raises_typed_error(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    with pytest.raises(MissingApiKeyError):
        classify(**GOOD_INPUT)  # no client injected, no key in env
