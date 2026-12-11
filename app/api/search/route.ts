import { NextRequest, NextResponse } from "next/server";
import { searchFeedback } from "@/lib/search";

// GET /api/search?q=&category=&sentiment=&source=&segment=&limit=
// Elasticsearch-backed when ELASTICSEARCH_URL is set, in-memory otherwise.
// Response: { items, total, source } where source says which path served it.
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const limit = p.get("limit") ? Number(p.get("limit")) : undefined;
  const result = await searchFeedback({
    q: p.get("q") ?? undefined,
    category: p.get("category") ?? undefined,
    sentiment: p.get("sentiment") ?? undefined,
    source: p.get("source") ?? undefined,
    segment: p.get("segment") ?? undefined,
    limit,
  });
  return NextResponse.json(result);
}
