import Anthropic from "@anthropic-ai/sdk";
import {
  CATEGORIZATION_SYSTEM_PROMPT,
  buildUserPrompt,
  type CategorizationResponse,
} from "./anthropic";
import type { ClassifyInput } from "./classifier-client";

// Allowed enum values, mirrored from lib/types.ts. Model output is checked
// against these so a hallucinated label never reaches the UI.
const ALLOWED: Record<string, string[]> = {
  theme: [
    "integrations", "performance", "mobile_experience", "collaboration",
    "search_discovery", "notifications", "pricing_billing", "onboarding",
    "reporting_analytics", "ai_features",
  ],
  sentiment: ["positive", "neutral", "negative"],
  feedback_type: ["feature_request", "bug", "churn_risk", "praise", "question"],
  ai_confidence: ["high", "medium", "low"],
};

const REQUIRED_FIELDS: (keyof CategorizationResponse)[] = [
  "theme", "sentiment", "feedback_type",
  "ai_summary", "ai_reasoning", "ai_confidence",
];

// Validate shape + enums. Throws on anything unexpected.
export function validateCategorization(
  parsed: Partial<CategorizationResponse>
): CategorizationResponse {
  for (const field of REQUIRED_FIELDS) {
    if (parsed[field] === undefined || parsed[field] === null) {
      throw new Error(`AI response missing required field: ${field}`);
    }
  }
  for (const [field, allowed] of Object.entries(ALLOWED)) {
    const value = parsed[field as keyof CategorizationResponse];
    if (!allowed.includes(value as string)) {
      throw new Error(`AI response has invalid ${field}: ${value}`);
    }
  }
  return parsed as CategorizationResponse;
}

// Direct path: Next.js route calls Anthropic itself. Used when no classifier
// service is configured, or as fallback when the gRPC service is unreachable.
// The API key is read server-side only and never reaches the browser.
export async function categorizeDirect(
  input: ClassifyInput
): Promise<CategorizationResponse> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");

  const client = new Anthropic({ apiKey });
  const message = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 800,
    system: CATEGORIZATION_SYSTEM_PROMPT,
    messages: [{ role: "user", content: buildUserPrompt(input as Parameters<typeof buildUserPrompt>[0]) }],
  });

  const rawContent = message.content[0];
  if (rawContent.type !== "text") {
    throw new Error("Unexpected non-text response from AI");
  }

  // Strip accidental markdown fences (prompt forbids them; tolerate anyway).
  const cleaned = rawContent.text
    .replace(/^```(?:json)?\n?/i, "")
    .replace(/\n?```$/i, "")
    .trim();

  return validateCategorization(JSON.parse(cleaned));
}
