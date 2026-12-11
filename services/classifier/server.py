"""gRPC server for the classifier service.

Run: python server.py   (PORT env var, default 50051)

Error mapping:
  ValidationError    -> INVALID_ARGUMENT   (caller's fault, safe to describe)
  MissingApiKeyError -> FAILED_PRECONDITION (service not configured)
  UpstreamError /
  ParseError         -> INTERNAL           (generic message, no leakage)
"""

import os
from concurrent import futures

import grpc

import classifier_pb2
import classifier_pb2_grpc
from classifier import (
    MissingApiKeyError,
    ParseError,
    UpstreamError,
    ValidationError,
    classify,
)

DEFAULT_PORT = 50051


class ClassifierServicer(classifier_pb2_grpc.ClassifierServicer):
    """Thin gRPC wrapper around classifier.classify()."""

    def __init__(self, client=None):
        # None means: build a real Anthropic client per call from env.
        # Tests inject a fake client here.
        self._client = client

    def Classify(self, request, context):
        try:
            result = classify(
                raw_text=request.raw_text,
                customer_name=request.customer_name,
                customer_segment=request.customer_segment,
                source=request.source,
                client=self._client,
            )
        except ValidationError as exc:
            context.abort(grpc.StatusCode.INVALID_ARGUMENT, str(exc))
        except MissingApiKeyError:
            context.abort(
                grpc.StatusCode.FAILED_PRECONDITION,
                "classifier is not configured",
            )
        except (UpstreamError, ParseError):
            context.abort(grpc.StatusCode.INTERNAL, "classification failed")
        return classifier_pb2.ClassifyResponse(**result)

    def Health(self, request, context):
        # Liveness only: does not call Anthropic, so it works with no key.
        return classifier_pb2.HealthResponse(status="ok")


def serve(port=None, client=None):
    """Start the server and block until terminated. Returns the server."""
    if port is None:
        port = int(os.environ.get("PORT", DEFAULT_PORT))
    server = grpc.server(futures.ThreadPoolExecutor(max_workers=10))
    classifier_pb2_grpc.add_ClassifierServicer_to_server(
        ClassifierServicer(client=client), server
    )
    server.add_insecure_port(f"[::]:{port}")
    server.start()
    print(f"classifier listening on port {port}", flush=True)
    return server


if __name__ == "__main__":
    serve().wait_for_termination()
