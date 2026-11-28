import { db } from "@/server/db/client";
import { handleShareImageRequest } from "@/server/share-image-http";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handleShareImageRequest(request, db);
}
