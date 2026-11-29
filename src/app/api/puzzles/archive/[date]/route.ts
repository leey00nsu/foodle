import { db } from "@/server/db/client";
import { handleGetArchiveDetail } from "@/server/puzzle-archive/archive-http";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  return handleGetArchiveDetail(request, db, date);
}
