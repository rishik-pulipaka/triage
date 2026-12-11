"use client";

import { useState } from "react";
import type { FeedbackItem } from "@/lib/types";

// Search UI backed by GET /api/search (Elasticsearch when configured,
// in-memory fallback otherwise; the response says which path served it).
export function SearchBar() {
  const [q, setQ] = useState("");
  const [sentiment, setSentiment] = useState("");
  const [results, setResults] = useState<FeedbackItem[] | null>(null);
  const [meta, setMeta] = useState("");
  const [loading, setLoading] = useState(false);

  async function runSearch() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (sentiment) params.set("sentiment", sentiment);
      params.set("limit", "10");
      const res = await fetch(`/api/search?${params}`);
      const data = await res.json();
      setResults(data.items);
      setMeta(`${data.total} match(es) via ${data.source}`);
    } catch {
      setMeta("Search failed. Try again.");
      setResults(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="mx-auto w-full max-w-7xl px-4 pt-6">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && runSearch()}
          placeholder="Search feedback (e.g. slack disconnect)..."
          className="min-w-64 flex-1 rounded-md border bg-background px-3 py-2 text-sm"
        />
        <select
          value={sentiment}
          onChange={(e) => setSentiment(e.target.value)}
          className="rounded-md border bg-background px-3 py-2 text-sm"
        >
          <option value="">Any sentiment</option>
          <option value="negative">Negative</option>
          <option value="neutral">Neutral</option>
          <option value="positive">Positive</option>
        </select>
        <button
          onClick={runSearch}
          disabled={loading}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          {loading ? "Searching..." : "Search"}
        </button>
        {meta && <span className="text-xs text-muted-foreground">{meta}</span>}
      </div>
      {results && (
        <ul className="mt-3 space-y-2">
          {results.map((item) => (
            <li key={item.id} className="rounded-md border p-3 text-sm">
              <span className="font-medium">{item.customer_name}</span>{" "}
              <span className="text-muted-foreground">
                {item.theme} · {item.sentiment} · RICE {item.rice.score}
              </span>
              <p className="mt-1">{item.ai_summary}</p>
            </li>
          ))}
          {results.length === 0 && (
            <li className="text-sm text-muted-foreground">No matches.</li>
          )}
        </ul>
      )}
    </section>
  );
}
