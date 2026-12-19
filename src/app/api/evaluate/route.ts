import { NextRequest, NextResponse } from "next/server";
import {
  extractClaimsWithFallback,
  generateGroundedExplanation,
} from "@/lib/claim-extractor";
import { evaluateCaseDeterministically } from "@/lib/policy-engine";
import { CaseInputSchema, EvaluationOutputSchema } from "@/lib/schemas";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsedInput = CaseInputSchema.safeParse(body);

    if (!parsedInput.success) {
      return NextResponse.json(
        {
          error: "Invalid case input payload",
          issues: parsedInput.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
        { status: 400 }
      );
    }

    const input = parsedInput.data;
    const { claims, mode } = await extractClaimsWithFallback(
      input.customer_message
    );

    const evaluation = evaluateCaseDeterministically(input, claims, mode);
    evaluation.reviewer_explanation = await generateGroundedExplanation(
      input,
      evaluation
    );

    const validatedOutput = EvaluationOutputSchema.parse(evaluation);
    return NextResponse.json(validatedOutput, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      {
        error: "Failed to evaluate case",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
