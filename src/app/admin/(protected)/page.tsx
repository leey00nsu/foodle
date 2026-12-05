import { redirect } from "next/navigation";

import { ADMIN_HOME_PATH } from "@/shared/lib/admin-routes";
import { requireAdminPageSession } from "@/server/admin/page-auth";

export default async function AdminIndexPage() {
  await requireAdminPageSession();
  redirect(ADMIN_HOME_PATH);
}
