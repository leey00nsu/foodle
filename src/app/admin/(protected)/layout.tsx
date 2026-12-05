import type { ReactNode } from "react";

import { AdminShell } from "@/features/admin-shell/admin-shell";
import { requireAdminPageSession } from "@/server/admin/page-auth";

export const dynamic = "force-dynamic";

export default async function ProtectedAdminLayout({ children }: { children: ReactNode }) {
  await requireAdminPageSession();
  return <AdminShell>{children}</AdminShell>;
}
