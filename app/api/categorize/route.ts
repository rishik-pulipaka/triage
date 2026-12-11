import { NextRequest, NextResponse } from "next/server";
import { classifyViaGrpc } from "@/lib/classifier-client";
import { categorizeDirect, validateCategorization } from "@/lib/categorize-direct";

// POST /api/categorize: re-categorize one feedback item with AI.
// Routing: if CLASSIFIER_GRPC_ADDR is set, the Python classifier microservice
// (gRPC/Protobuf) handles it; if that call fails we log and fall back to
// calling Anthropic directly from this route. With no address configured,
// behavior is exactly the original direct path.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { raw_text, customer_name, customer_segment, source } = body;

    if (!raw_text || !customer_name || !customer_segment || !source) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }
    const input = { raw_text, customer_name, customer_segment, source };

    if (process.env.CLASSIFIER_GRPC_ADDR) {
      try {
        const result = await classifyViaGrpc(input);
        return NextResponse.json(validateCategorization(result));
      } catch (err) {
        console.error("[categorize] gRPC classifier failed, falling back:", err);
      }
    }

    const result = await categorizeDirect(input);
    return NextResponse.json(result);
  } catch (err) {
    console.error("[categorize] Error:", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "AI service temporarily unavailable" },
      { status: 500 }
    );
  }
}
