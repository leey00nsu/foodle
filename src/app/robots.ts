import { ADMIN_ROOT_PATH } from "@/shared/lib/admin-routes";
import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", disallow: ADMIN_ROOT_PATH },
  };
}
