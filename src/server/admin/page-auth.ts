import "server-only";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { ADMIN_RETURN_TO_HEADER, adminLoginUrl } from "@/features/admin-shell/routes";
import { db } from "@/server/db/client";

import { ADMIN_SESSION_COOKIE, adminConfig, readAdminSession } from "./session";

export const getAdminPageSession = cache(async () => {
  const config = adminConfig();
  if (!config) return null;
  const token = (await cookies()).get(ADMIN_SESSION_COOKIE)?.value;
  try {
    return await readAdminSession(db, config, token);
  } catch {
    console.error("admin_page_unavailable");
    return null;
  }
});

export async function requireAdminPageSession() {
  const session = await getAdminPageSession();
  if (!session) {
    redirect(adminLoginUrl((await headers()).get(ADMIN_RETURN_TO_HEADER)));
  }
  return session;
}
