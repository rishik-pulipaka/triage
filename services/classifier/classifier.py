"""Core classification logic, mirrored from the Next.js /api/categorize route.

The prompt text below is copied from lib/anthropic.ts so both paths ask
Claude for exactly the same thing. Keep the two in sync if either changes.
"""

import json
import os
import re

MODEL = "claude-sonnet-4-6"
MAX_TOKENS = 800

# Mirrors CATEGORIZATION_SYSTEM_PROMPT in lib/anthropic.ts.
SYSTEM_PROMPT = (
    "You are a product feedback analyst. Analyze the feedback and return "
    "ONLY valid JSON — no markdown fences, no preamble, no explanation. "
    "Your response must be a single JSON object and nothing else."
)

THEMES = {
    "integrations",
    "performance",
    "mobile_experience",
    "collaboration",
    "search_discovery",
    "notifications",
    "pricing_billing",
    "onboarding",
    "reporting_analytics",
    "ai_features",
}
SENTIMENTS = {"positive", "neutral", "negative"}
FEEDBACK_TYPES = {"feature_request", "bug", "churn_risk", "praise", "question"}
CONFIDENCES = {"high", "medium", "low"}

# Enum field -> allowed values. ai_summary/ai_reasoning are free text.
ENUM_FIELDS = {
    "theme": THEMES,
    "sentiment": SENTIMENTS,
    "feedback_type": FEEDBACK_TYPES,
    "ai_confidence": CONFIDENCES,
}
REQUIRED_FIELDS = [
    "theme",
    "sentiment",
    "feedback_type",
    "ai_summary",
    "ai_reasoning",
    "ai_confidence",
]
INPUT_FIELDS = ["raw_text", "customer_name", "customer_segment", "source"]


class ClassifierError(Exception):
    """Base class for all classifier errors."""


class ValidationError(ClassifierError):
    """Caller sent bad input (missing/empty fields)."""


class MissingApiKeyError(ClassifierError):
    """ANTHROPIC_API_KEY is not set, so no real client can be built."""


class UpstreamError(ClassifierError):
    """The Anthropic call itself failed."""


class ParseError(ClassifierError):
    """Claude replied, but not with valid 6-field JSON."""


def build_user_prompt(raw_text, customer_name, customer_segment, source):
    """Mirror buildUserPrompt() in lib/anthropic.ts, word for word."""
    return f"""Analyze this product feedback and return a JSON object with exactly these 6 keys:
- theme: one of: integrations, performance, mobile_experience, collaboration, search_discovery, notifications, pricing_billing, onboarding, reporting_analytics, ai_features
- sentiment: one of: positive, neutral, negative
- feedback_type: one of: feature_request, bug, churn_risk, praise, question
- ai_summary: one sentence plain string summarizing the feedback
- ai_reasoning: 1-2 sentences explaining why this categorization makes sense
- ai_confidence: one of: high, medium, low — must be "low" if the feedback is vague, subjective, or ambiguous

Feedback details:
Customer: {customer_name}
Segment: {customer_segment}
Source: {source}
Feedback: "{raw_text}"

Return only the JSON object."""


def validate_input(raw_text, customer_name, customer_segment, source):
    """All four fields are required, same as the Next.js route's 400 check."""
    values = {
        "raw_text": raw_text,
        "customer_name": customer_name,
        "customer_segment": customer_segment,
        "source": source,
    }
    for field in INPUT_FIELDS:
        value = values[field]
        if not isinstance(value, str) or not value.strip():
            raise ValidationError(f"missing or empty field: {field}")


def strip_fences(text):
    """Remove accidental ```json fences, same as the Next.js route."""
    cleaned = re.sub(r"^```(?:json)?\n?", "", text.strip(), flags=re.IGNORECASE)
    cleaned = re.sub(r"\n?```$", "", cleaned, flags=re.IGNORECASE)
    return cleaned.strip()


def parse_response(text):
    """Parse Claude's reply and validate all 6 fields plus enum membership."""
    try:
        parsed = json.loads(strip_fences(text))
    except (json.JSONDecodeError, TypeError) as exc:
        raise ParseError("model did not return valid JSON") from exc

    if not isinstance(parsed, dict):
        raise ParseError("model response is not a JSON object")

    for field in REQUIRED_FIELDS:
        value = parsed.get(field)
        if not isinstance(value, str) or not value.strip():
            raise ParseError(f"model response missing required field: {field}")

    for field, allowed in ENUM_FIELDS.items():
        if parsed[field] not in allowed:
            raise ParseError(f"invalid {field}: {parsed[field]!r}")

    # Return only the 6 known fields, in contract order.
    return {field: parsed[field] for field in REQUIRED_FIELDS}


def _default_client():
    """Build a real Anthropic client from the env key (never hardcoded)."""
    api_key = os.environ.get("ANTHROPIC_API_KEY")
    if not api_key:
        raise MissingApiKeyError("ANTHROPIC_API_KEY is not set")
    # Imported lazily so tests with a fake client need no SDK setup.
    from anthropic import Anthropic

    return Anthropic(api_key=api_key)


def classify(raw_text, customer_name, customer_segment, source, client=None):
    """Classify one feedback item. `client` is injectable for tests.

    Returns a dict with the 6 response fields. Raises ValidationError,
    MissingApiKeyError, UpstreamError, or ParseError.
    """
    validate_input(raw_text, customer_name, customer_segment, source)

    if client is None:
        client = _default_client()

    try:
        message = client.messages.create(
            model=MODEL,
            max_tokens=MAX_TOKENS,
            system=SYSTEM_PROMPT,
            messages=[
                {
                    "role": "user",
                    "content": build_user_prompt(
                        raw_text, customer_name, customer_segment, source
                    ),
                }
            ],
        )
    except ClassifierError:
        raise
    except Exception as exc:
        # Generic message: upstream errors must not leak keys or internals.
        raise UpstreamError("upstream classification call failed") from exc

    # The SDK returns content blocks; the first must be text.
    try:
        block = message.content[0]
        if getattr(block, "type", "text") != "text":
            raise ParseError("unexpected non-text response from model")
        text = block.text
    except ParseError:
        raise
    except (AttributeError, IndexError, TypeError) as exc:
        raise ParseError("unexpected response shape from model") from exc

    return parse_response(text)
