import { db } from "@/server/db/client";
import { handleCookRequest } from "@/server/play/cook-http";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ date: string }> }) {
  const now = new Date();
  const { date } = await params;
  return handleCookRequest(request, db, now, date);
}
