import { db } from "@/db/client";
import { handleCookStatus } from "@/services/cook-http";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ submissionId: string }> },
) {
  return handleCookStatus(request, db, (await params).submissionId);
}
