"""Unit tests for the gRPC servicer: health and error-code mapping."""

import grpc
import pytest

import classifier_pb2
from conftest import GOOD_INPUT, GOOD_RESULT, FakeAnthropic
from server import ClassifierServicer


class FakeAbort(Exception):
    def __init__(self, code, details):
        super().__init__(details)
        self.code = code
        self.details = details


class FakeContext:
    """context.abort() in real gRPC raises; mirror that here."""

    def abort(self, code, details):
        raise FakeAbort(code, details)


def make_request(**overrides):
    return classifier_pb2.ClassifyRequest(**{**GOOD_INPUT, **overrides})


def test_health_returns_ok_without_api_key(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    servicer = ClassifierServicer()  # no client: health must not need one
    response = servicer.Health(classifier_pb2.HealthRequest(), FakeContext())
    assert response.status == "ok"


def test_classify_happy_path_over_servicer():
    servicer = ClassifierServicer(client=FakeAnthropic())
    response = servicer.Classify(make_request(), FakeContext())
    assert response.theme == GOOD_RESULT["theme"]
    assert response.sentiment == GOOD_RESULT["sentiment"]
    assert response.feedback_type == GOOD_RESULT["feedback_type"]
    assert response.ai_summary == GOOD_RESULT["ai_summary"]
    assert response.ai_reasoning == GOOD_RESULT["ai_reasoning"]
    assert response.ai_confidence == GOOD_RESULT["ai_confidence"]


def test_empty_input_maps_to_invalid_argument():
    servicer = ClassifierServicer(client=FakeAnthropic())
    with pytest.raises(FakeAbort) as excinfo:
        servicer.Classify(make_request(raw_text=""), FakeContext())
    assert excinfo.value.code == grpc.StatusCode.INVALID_ARGUMENT


def test_upstream_failure_maps_to_internal_without_leakage():
    client = FakeAnthropic(error=RuntimeError("boom, key=SECRETVALUE"))
    servicer = ClassifierServicer(client=client)
    with pytest.raises(FakeAbort) as excinfo:
        servicer.Classify(make_request(), FakeContext())
    assert excinfo.value.code == grpc.StatusCode.INTERNAL
    assert "SECRETVALUE" not in excinfo.value.details


def test_parse_failure_maps_to_internal():
    servicer = ClassifierServicer(client=FakeAnthropic(text="not json"))
    with pytest.raises(FakeAbort) as excinfo:
        servicer.Classify(make_request(), FakeContext())
    assert excinfo.value.code == grpc.StatusCode.INTERNAL


def test_missing_api_key_maps_to_failed_precondition(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    servicer = ClassifierServicer()  # real client path, but no key set
    with pytest.raises(FakeAbort) as excinfo:
        servicer.Classify(make_request(), FakeContext())
    assert excinfo.value.code == grpc.StatusCode.FAILED_PRECONDITION
