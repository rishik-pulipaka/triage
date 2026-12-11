import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/categorize/route";
import { validateCategorization } from "@/lib/categorize-direct";

function req(body: unknown) {
  return new NextRequest("http://localhost/api/categorize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  delete process.env.CLASSIFIER_GRPC_ADDR;
  delete process.env.ANTHROPIC_API_KEY;
});

describe("POST /api/categorize", () => {
  it("returns 400 when required fields are missing", async () => {
    const res = await POST(req({ raw_text: "hello" }));
    expect(res.status).toBe(400);
  });

  it("returns generic 500 when no classifier and no API key configured", async () => {
    const res = await POST(req({
      raw_text: "app crashes", customer_name: "A",
      customer_segment: "smb", source: "slack",
    }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("AI service temporarily unavailable");
  });
});

describe("validateCategorization", () => {
  const valid = {
    theme: "performance", sentiment: "negative", feedback_type: "bug",
    ai_summary: "Slow.", ai_reasoning: "Reports lag.", ai_confidence: "high",
  } as const;

  it("accepts a valid 6-field response", () => {
    expect(validateCategorization({ ...valid }).theme).toBe("performance");
  });

  it("rejects a missing field", () => {
    const { ai_summary, ...rest } = valid;
    expect(() => validateCategorization(rest as any)).toThrow(/missing required field/);
  });

  it("rejects a hallucinated enum value", () => {
    expect(() => validateCategorization({ ...valid, theme: "banana" as any })).toThrow(/invalid theme/);
  });
});
