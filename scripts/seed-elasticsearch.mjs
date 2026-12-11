// Seed the Elasticsearch "feedback" index from data/feedback.json.
// Usage: ELASTICSEARCH_URL=http://localhost:9200 node scripts/seed-elasticsearch.mjs
// Plain fetch, no dependencies. Safe to re-run: index is recreated fresh.
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";

const base = (process.env.ELASTICSEARCH_URL ?? "http://localhost:9200").replace(/\/$/, "");
const index = process.env.ELASTICSEARCH_INDEX ?? "feedback";
const headers = { "Content-Type": "application/json" };
if (process.env.ELASTICSEARCH_API_KEY) {
  headers.Authorization = `ApiKey ${process.env.ELASTICSEARCH_API_KEY}`;
}

async function call(method, urlPath, body, contentType) {
  const res = await fetch(`${base}${urlPath}`, {
    method,
    headers: contentType ? { ...headers, "Content-Type": contentType } : headers,
    body,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${urlPath} -> ${res.status}: ${text}`);
  return text ? JSON.parse(text) : {};
}

// Mapping: text fields are analyzed for full-text search; keyword fields are
// exact-match filters; rice_score is numeric so results can sort by it.
const mapping = {
  mappings: {
    properties: {
      raw_text: { type: "text" },
      ai_summary: { type: "text" },
      customer_name: { type: "text" },
      theme: { type: "keyword" },
      sentiment: { type: "keyword" },
      feedback_type: { type: "keyword" },
      source: { type: "keyword" },
      customer_segment: { type: "keyword" },
      ai_confidence: { type: "keyword" },
      rice_score: { type: "float" },
      created_at: { type: "date" },
    },
  },
};

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const items = JSON.parse(readFileSync(path.join(root, "data", "feedback.json"), "utf8"));

try {
  // Recreate the index so mapping changes always apply cleanly.
  await fetch(`${base}/${index}`, { method: "DELETE", headers }).catch(() => {});
  await call("PUT", `/${index}`, JSON.stringify(mapping));
  console.log(`Created index "${index}" with mapping.`);

  // Bulk API: alternating action/document lines (NDJSON).
  const lines = [];
  for (const item of items) {
    lines.push(JSON.stringify({ index: { _index: index, _id: item.id } }));
    lines.push(JSON.stringify({ ...item, rice_score: item.rice.score }));
  }
  const bulk = await call("POST", "/_bulk?refresh=true", lines.join("\n") + "\n", "application/x-ndjson");
  if (bulk.errors) throw new Error("Bulk indexing reported errors: " + JSON.stringify(bulk.items?.slice(0, 2)));
  console.log(`Indexed ${items.length} feedback items into "${index}".`);
} catch (err) {
  console.error("Seed failed:", err.message);
  console.error("Is Elasticsearch running? Try: docker compose up -d elasticsearch");
  process.exit(1);
}
