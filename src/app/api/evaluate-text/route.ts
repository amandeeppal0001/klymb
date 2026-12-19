import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  extractClaimsWithFallback,
  generateGroundedExplanation,
} from "@/lib/claim-extractor";
import { evaluateCaseDeterministically } from "@/lib/policy-engine";
import { EvaluationOutputSchema } from "@/lib/schemas";
import { parsePlainTextCaseWithFallback } from "@/lib/text-case-parser";

const PlainTextRequestSchema = z.object({
  case_id: z.string().optional(),
  policy_text: z.string().min(5, "Please provide your company policy text"),
  records_text: z
    .string()
    .min(5, "Please provide verified transaction/register records"),
  customer_message: z.string().min(3, "Please provide the customer request"),
  attachments: z.array(z.string()).default([]),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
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

    const structuredCase = await parsePlainTextCaseWithFallback(parsedReq.data);
    const { claims, mode } = await extractClaimsWithFallback(
      structuredCase.customer_message
    );

    const evaluation = evaluateCaseDeterministically(structuredCase, claims, mode);
    evaluation.reviewer_explanation = await generateGroundedExplanation(
      structuredCase,
      evaluation
    );

    const validatedOutput = EvaluationOutputSchema.parse(evaluation);
    return NextResponse.json(
      {
        evaluation: validatedOutput,
        parsed_case: structuredCase,
      },
      { status: 200 }
    );
  } catch (error) {
    return NextResponse.json(
      {
        error: "Failed to evaluate custom policy text",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
