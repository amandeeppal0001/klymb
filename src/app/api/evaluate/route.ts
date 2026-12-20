import { NextRequest, NextResponse } from "next/server";
import { extractClaimsWithFallback } from "@/lib/claim-extractor";
import { evaluateCaseDeterministically } from "@/lib/policy-engine";
import { CaseInputSchema, EvaluationOutputSchema } from "@/lib/schemas";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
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

    const validatedOutput = EvaluationOutputSchema.parse(evaluateCaseDeterministically(input, claims, mode));
    return NextResponse.json(validatedOutput, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Unable to validate or evaluate this case" }, { status: 422 });
  }
}
