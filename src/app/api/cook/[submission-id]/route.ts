import { db } from "@/server/db/client";
import { handleCookStatus } from "@/server/play/cook-http";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ "submission-id": string }> },
) {
  const { "submission-id": submissionId } = await params;
  return handleCookStatus(request, db, submissionId);
}
