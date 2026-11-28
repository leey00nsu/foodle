import { db } from "@/db/client";
import { handleShareImageRequest } from "@/services/share-image-http";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handleShareImageRequest(request, db);
}
