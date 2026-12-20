import { NextRequest, NextResponse } from "next/server";
import { verifyPolicy } from "@/lib/verify-policy";
import { z } from "zod";
import { extractClaimsWithFallback } from "@/lib/claim-extractor";
import { evaluateCaseDeterministically } from "@/lib/policy-engine";
import { EvaluationOutputSchema } from "@/lib/schemas";
import { parsePlainTextCaseDeterministically } from "@/lib/text-case-parser";

const PlainTextRequestSchema = z.object({
  case_id: z.string().min(1).optional(),
  evaluation_date: z.string().optional(),
  policy_text: z.string().min(5, "Please provide your company policy text"),
  records_text: z
    .string()
    .min(5, "Please provide verified transaction/register records"),
  customer_message: z.string().min(3, "Please provide the customer request"),
  attachments: z.array(z.string()).default([]),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsedReq = PlainTextRequestSchema.safeParse(body);

    if (!parsedReq.success) {
      return NextResponse.json(
        {
          error: "Invalid custom policy request",
          issues: parsedReq.error.issues.map((i) => ({
            path: i.path.join("."),
            message: i.message,
          })),
        },
        { status: 400 }
      );
    }

    const structuredCase = parsePlainTextCaseDeterministically(parsedReq.data);
    if (process.env.VERIFY_POLICY_WITH_GEMINI === "true") {
      const packet = structuredCase.policy_packet;
      try {
        if (!process.env.GEMINI_API_KEY) throw Error("Missing key");
        const review = await verifyPolicy(packet, process.env.GEMINI_API_KEY);
        packet.review_required ??= review.review_required;
      } catch {
        packet.review_required ??= "Policy compilation or independent verification failed";
      }
    }
    const { claims, mode } = await extractClaimsWithFallback(
      structuredCase.customer_message
    );

    const validatedOutput = EvaluationOutputSchema.parse(evaluateCaseDeterministically(structuredCase, claims, mode));
    return NextResponse.json(
      {
        evaluation: validatedOutput,
        parsed_case: structuredCase,
      },
      { status: 200 }
    );
  } catch {
    return NextResponse.json({ error: "Unable to validate or evaluate this case" }, { status: 422 });
  }
}
