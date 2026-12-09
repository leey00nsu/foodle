import { db } from "@/server/db/client";
import { handleArchivePlayRequest } from "@/server/play/today-http";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ date: string }> }) {
  const now = new Date();
  const { date } = await params;
  return handleArchivePlayRequest(request, db, date, now);
}
