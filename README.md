# Triage — AI-Powered Feedback Dashboard

Triage helps product teams turn scattered customer feedback (support tickets,
Slack, sales calls, social) into a ranked, defensible roadmap. Each feedback
item is categorized by Claude (theme, sentiment, type, summary, reasoning,
confidence), scored with the RICE prioritization framework, and presented in
a filterable dashboard where every AI decision is visible and editable.
AI as copilot, not autopilot: low-confidence items land in a Needs Review
queue, and human overrides are tracked so AI acceptance rate is measurable.

Built over a simulated dataset of 75 feedback items (`data/feedback.json`).
Product docs: [PRD](docs/PRD.md) · [Schema](docs/SCHEMA.md) · [Metrics](docs/METRICS.md)

## Architecture

```
Browser
  |
  |  GET /  (dashboard + search)     POST /api/categorize    GET /api/search
  v
Next.js 14 App Router (TypeScript, Node runtime)
  |
  +-- app/page.tsx            Server component: loads dataset -> Dashboard
  +-- components/dashboard    Client: filters, RICE sort, charts, overrides
  +-- components/search-bar   Client: search UI over /api/search
  |
  +-- POST /api/categorize    Re-categorize one item with AI
  |     |
  |     +-- CLASSIFIER_GRPC_ADDR set?
  |           yes -> Python classifier microservice (gRPC/Protobuf)
  |                  proto/classifier.proto, services/classifier/
  |                  (falls back to direct path if unreachable)
  |           no  -> Anthropic API directly from the route handler
  |
  +-- GET /api/search?q=&category=&sentiment=&source=&segment=&limit=
        |
        +-- ELASTICSEARCH_URL set?
              yes -> Elasticsearch "feedback" index
                     multi_match over raw_text^2/ai_summary/customer_name,
                     term filters, relevance + RICE sort
              no  -> in-memory search over the bundled dataset
                     (same filters; app runs standalone, zero infra)
```

Design notes:

- **The Anthropic API key never reaches the browser.** It is read server-side
  only, in the route handler or in the classifier service.
- **Classifier as a microservice:** categorization is the one piece that
  benefits from independent scaling and a Python/ML runtime, so it sits behind
  a typed Protobuf contract (`Classify`, `Health`). The Next.js route keeps a
  direct-Anthropic fallback so the app never hard-depends on the service.
- **Elasticsearch for search, with a fallback:** full-text relevance plus
  exact-match keyword filters is exactly what ES is for. When no cluster is
  configured, the same API searches in memory, so the demo always works.
- **Strict JSON contract with the model:** the prompt demands only JSON with
  6 fields and enumerated values; responses are fence-stripped, parsed, and
  validated (required fields + enum membership) before reaching the UI.

## Run it

### App only (zero infrastructure)

```bash
npm install
cp .env.local.example .env.local   # add your ANTHROPIC_API_KEY
npm run dev                        # http://localhost:3000
```

Dashboard, in-memory search, and direct categorization all work. This is the
default deployment shape.

### Full stack (Elasticsearch + classifier service)

```bash
docker compose up -d               # Elasticsearch :9200, classifier :50051
npm run seed:es                    # create index + bulk-load 75 items
CLASSIFIER_GRPC_ADDR=localhost:50051 \
ELASTICSEARCH_URL=http://localhost:9200 \
npm run dev
```

Search responses include `"source": "elasticsearch" | "memory"` so you can
verify which path served a query. The compose file disables Elasticsearch
security for local development only — never run it that way on a network.

Classifier service on its own: see
[services/classifier/README.md](services/classifier/README.md).

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | For AI re-analysis | Anthropic API key (server-side only) |
| `CLASSIFIER_GRPC_ADDR` | No | e.g. `localhost:50051`; routes categorization via gRPC |
| `ELASTICSEARCH_URL` | No | e.g. `http://localhost:9200`; enables ES-backed search |
| `ELASTICSEARCH_INDEX` | No | Index name (default `feedback`) |
| `ELASTICSEARCH_API_KEY` | No | API key for secured/hosted clusters |
| `PORT` | No | Classifier service port (default `50051`) |

## Tests

```bash
npm test                                            # vitest: search + routes
python -m pytest services/classifier/tests -q       # pytest: classifier
npm run type-check && npm run build
```

Tests mock Anthropic, Elasticsearch, and gRPC — no live services or API keys
needed. CI (`.github/workflows/ci.yml`) runs both suites plus type-check and
build on every push and PR.

## Honest scope

Single-user prototype over simulated data: no auth, no database (dataset is a
bundled JSON file; edits live in session state), no live source integrations.
Those are explicit MVP non-goals in the PRD. The production path — Postgres
persistence, webhook ingestion, async categorization queue, workspaces — is
designed in the docs and the architecture above is shaped for it: the
classifier is already a separate service, and search is already indexed.
