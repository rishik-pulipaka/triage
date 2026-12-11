# Triage classifier service

Python gRPC microservice that classifies one piece of product feedback with
Claude. It mirrors the Next.js `POST /api/categorize` route exactly: same
model (`claude-sonnet-4-6`), same `max_tokens` (800), same prompt text as
`lib/anthropic.ts`, same strict 6-field JSON response (`theme`, `sentiment`,
`feedback_type`, `ai_summary`, `ai_reasoning`, `ai_confidence`). On top of the
route it also validates that the enum fields hold allowed values.

Contract: [`../../proto/classifier.proto`](../../proto/classifier.proto)
(package `triage.classifier.v1`, service `Classifier` with `Classify` and
`Health` RPCs).

## Layout

- `classifier.py` — core logic: prompt building, Anthropic call (client is
  injectable for tests), fence stripping, 6-field + enum validation, typed
  errors (`ValidationError`, `MissingApiKeyError`, `UpstreamError`,
  `ParseError`).
- `server.py` — gRPC server wrapper and error-code mapping.
- `classifier_pb2.py`, `classifier_pb2_grpc.py` — generated stubs, committed
  so the service runs without protoc. Regenerate with `./generate.sh`
  (needs `grpcio-tools` from `requirements-dev.txt`).
- `tests/` — pytest unit tests using a fake Anthropic client. No live calls.

## Environment variables

- `ANTHROPIC_API_KEY` — required for `Classify` calls. Read from the
  environment only; never commit a key. Not needed for `Health` or tests.
- `PORT` — listen port, defaults to `50051`.

## Run locally

```bash
cd services/classifier
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
ANTHROPIC_API_KEY=... python server.py
```

## Run with Docker

Build context is this directory:

```bash
cd services/classifier
docker build -t triage-classifier .
docker run --rm -p 50051:50051 -e ANTHROPIC_API_KEY=... triage-classifier
```

## Health check

`Health` is liveness only: it returns `status: "ok"` without calling
Anthropic, so it works even with no API key configured. Quick check with the
committed stubs:

```bash
cd services/classifier
python3 -c "
import grpc, classifier_pb2, classifier_pb2_grpc
stub = classifier_pb2_grpc.ClassifierStub(grpc.insecure_channel('localhost:50051'))
print(stub.Health(classifier_pb2.HealthRequest()).status)
"
```

## Tests

```bash
cd services/classifier
pip install -r requirements-dev.txt
python -m pytest tests/ -q
```

## Error mapping

| Condition                              | gRPC status          |
| -------------------------------------- | -------------------- |
| Missing/empty input field              | `INVALID_ARGUMENT`   |
| `ANTHROPIC_API_KEY` not set at call time | `FAILED_PRECONDITION` |
| Anthropic call failed, or reply was not valid 6-field JSON / had an invalid enum | `INTERNAL` (generic message, no upstream detail or key leakage) |

## How Next.js calls it

The Next.js app stays the public HTTP layer; it should call this service
server-side only (from the `/api/categorize` route handler, never from the
browser) using a Node gRPC client such as `@grpc/grpc-js` with
`@grpc/proto-loader`, loading `proto/classifier.proto` from the repo root:

1. Read the service address from a server env var (e.g.
   `CLASSIFIER_ADDR=localhost:50051` in local dev).
2. Call `Classify` with `raw_text`, `customer_name`, `customer_segment`, and
   `source` from the request body — the same four fields the route already
   validates.
3. Map the response fields (`theme`, `sentiment`, `feedback_type`,
   `ai_summary`, `ai_reasoning`, `ai_confidence`) straight into the JSON the
   route returns today; the names already match.
4. Translate gRPC errors back to HTTP: `INVALID_ARGUMENT` → 400,
   `FAILED_PRECONDITION`/`INTERNAL` → 500 with the existing generic
   "AI service temporarily unavailable" body.

That Next.js wiring is intentionally not part of this service; this directory
plus `proto/` is the whole change.
