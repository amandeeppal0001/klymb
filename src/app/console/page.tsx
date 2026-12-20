import { ReviewerWorkbench } from "@/components/ReviewerWorkbench";

export const metadata = { title: "Reviewer Console | True Ledger+" };

export default async function ConsolePage({
  searchParams,
}: {
  searchParams: Promise<{ demo?: string }>;
}) {
  const paired = (await searchParams).demo === "paired";
  return <ReviewerWorkbench key={paired ? "paired" : "review"} pairedDemo={paired} />;
}
