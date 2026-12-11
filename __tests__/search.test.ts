import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSearchQuery, searchFeedback, searchInMemory } from "@/lib/search";

afterEach(() => {
  delete process.env.ELASTICSEARCH_URL;
  vi.restoreAllMocks();
});

describe("buildSearchQuery", () => {
  it("builds multi_match over text fields with raw_text boosted", () => {
    const q = buildSearchQuery({ q: "slack disconnect" });
    const must = q.query.bool.must[0] as any;
    expect(must.multi_match.query).toBe("slack disconnect");
    expect(must.multi_match.fields).toContain("raw_text^2");
    expect(must.multi_match.fields).toContain("ai_summary");
  });

  it("adds term filters only for provided params, category maps to theme", () => {
    const q = buildSearchQuery({ category: "integrations", sentiment: "negative" });
    expect(q.query.bool.filter).toEqual([
      { term: { theme: "integrations" } },
      { term: { sentiment: "negative" } },
    ]);
    expect(buildSearchQuery({}).query.bool.filter).toEqual([]);
  });

  it("uses match_all with no query text and caps limit", () => {
    const q = buildSearchQuery({ limit: 5000 });
    expect(q.query.bool.must).toEqual([{ match_all: {} }]);
    expect(q.size).toBe(100);
  });
});

describe("searchInMemory fallback", () => {
  it("matches query text case-insensitively", () => {
    const res = searchInMemory({ q: "SLACK", limit: 100 });
    expect(res.source).toBe("memory");
    expect(res.total).toBeGreaterThan(0);
    expect(res.items[0].raw_text.toLowerCase()).toContain("slack");
  });

  it("applies category and sentiment filters together", () => {
    const res = searchInMemory({ category: "integrations", sentiment: "negative", limit: 100 });
    expect(res.items.every((i) => i.theme === "integrations" && i.sentiment === "negative")).toBe(true);
  });

  it("empty query returns filtered set, sorted by RICE desc, respecting limit", () => {
    const res = searchInMemory({ limit: 5 });
    expect(res.items).toHaveLength(5);
    expect(res.total).toBe(75);
    const scores = res.items.map((i) => i.rice.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });
});

describe("searchFeedback", () => {
  it("uses memory when ELASTICSEARCH_URL is unset", async () => {
    const res = await searchFeedback({ q: "slack" });
    expect(res.source).toBe("memory");
  });

  it("queries Elasticsearch and maps hits when URL is set", async () => {
    process.env.ELASTICSEARCH_URL = "http://localhost:9200";
    const fakeFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        hits: {
          total: { value: 1 },
          hits: [{ _source: { id: "fb_001", raw_text: "x", rice_score: 720, rice: { score: 720 } } }],
        },
      }),
    })) as unknown as typeof fetch;
    const res = await searchFeedback({ q: "slack" }, fakeFetch);
    expect(res.source).toBe("elasticsearch");
    expect(res.total).toBe(1);
    expect(res.items[0].id).toBe("fb_001");
    expect(fakeFetch).toHaveBeenCalledWith(
      "http://localhost:9200/feedback/_search",
      expect.objectContaining({ method: "POST" })
    );
  });

  it("falls back to memory when Elasticsearch errors", async () => {
    process.env.ELASTICSEARCH_URL = "http://localhost:9200";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fakeFetch = vi.fn(async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch;
    const res = await searchFeedback({ q: "slack" }, fakeFetch);
    expect(res.source).toBe("memory");
    expect(res.total).toBeGreaterThan(0);
  });
});
