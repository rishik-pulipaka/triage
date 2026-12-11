import { getAllFeedback } from "./data";
import type { FeedbackItem } from "./types";

// Elasticsearch-backed search with an in-memory fallback.
// If ELASTICSEARCH_URL is set we query the "feedback" index; otherwise (or on
// any ES error) we search the bundled dataset in memory, so the app always
// runs standalone with zero infrastructure.

export interface SearchParams {
  q?: string;
  category?: string; // maps to the theme field
  sentiment?: string;
  source?: string;
  segment?: string;
  limit?: number;
}

export interface SearchResult {
  items: FeedbackItem[];
  total: number;
  source: "elasticsearch" | "memory";
}

const MAX_LIMIT = 100;

function clampLimit(limit?: number): number {
  if (!limit || Number.isNaN(limit) || limit < 1) return 20;
  return Math.min(Math.floor(limit), MAX_LIMIT);
}

// Pure function: build the Elasticsearch query DSL. Kept separate so it is
// unit-testable without a live cluster.
export function buildSearchQuery(params: SearchParams) {
  const filters: Record<string, unknown>[] = [];
  if (params.category) filters.push({ term: { theme: params.category } });
  if (params.sentiment) filters.push({ term: { sentiment: params.sentiment } });
  if (params.source) filters.push({ term: { source: params.source } });
  if (params.segment)
    filters.push({ term: { customer_segment: params.segment } });

  // Full-text match across the human-readable fields, raw text weighted most.
  const must = params.q
    ? [
        {
          multi_match: {
            query: params.q,
            fields: ["raw_text^2", "ai_summary", "customer_name"],
          },
        },
      ]
    : [{ match_all: {} }];

  return {
    size: clampLimit(params.limit),
    query: { bool: { must, filter: filters } },
    // Relevance first, then RICE score as the tiebreaker.
    sort: [{ _score: "desc" }, { rice_score: "desc" }],
  };
}

// In-memory fallback: substring match + the same filters as the ES path.
export function searchInMemory(
  params: SearchParams,
  items: FeedbackItem[] = getAllFeedback()
): SearchResult {
  const q = params.q?.toLowerCase();
  const matched = items.filter((item) => {
    if (params.category && item.theme !== params.category) return false;
    if (params.sentiment && item.sentiment !== params.sentiment) return false;
    if (params.source && item.source !== params.source) return false;
    if (params.segment && item.customer_segment !== params.segment) return false;
    if (!q) return true;
    return [item.raw_text, item.ai_summary, item.customer_name].some((field) =>
      field.toLowerCase().includes(q)
    );
  });
  // Highest RICE first, matching the dashboard's default ranking.
  const sorted = [...matched].sort((a, b) => b.rice.score - a.rice.score);
  return {
    items: sorted.slice(0, clampLimit(params.limit)),
    total: matched.length,
    source: "memory",
  };
}

// Main entry: Elasticsearch when configured, memory otherwise/on failure.
export async function searchFeedback(
  params: SearchParams,
  fetchFn: typeof fetch = fetch
): Promise<SearchResult> {
  const baseUrl = process.env.ELASTICSEARCH_URL;
  if (!baseUrl) return searchInMemory(params);

  const index = process.env.ELASTICSEARCH_INDEX ?? "feedback";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (process.env.ELASTICSEARCH_API_KEY) {
    headers.Authorization = `ApiKey ${process.env.ELASTICSEARCH_API_KEY}`;
  }

  try {
    const res = await fetchFn(`${baseUrl.replace(/\/$/, "")}/${index}/_search`, {
      method: "POST",
      headers,
      body: JSON.stringify(buildSearchQuery(params)),
    });
    if (!res.ok) throw new Error(`Elasticsearch responded ${res.status}`);
    const data = await res.json();
    const hits = data.hits?.hits ?? [];
    // Documents store rice_score flattened; restore the nested shape.
    const items = hits.map((hit: { _source: Record<string, unknown> }) => {
      const { rice_score, ...rest } = hit._source;
      return {
        ...rest,
        rice: (rest.rice as object) ?? { score: rice_score },
      } as FeedbackItem;
    });
    return {
      items,
      total: data.hits?.total?.value ?? items.length,
      source: "elasticsearch",
    };
  } catch (err) {
    // Search must never hard-fail the dashboard: fall back to memory.
    console.error("[search] Elasticsearch failed, using memory:", err);
    return searchInMemory(params);
  }
}
