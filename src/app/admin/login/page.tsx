import Image from "next/image";
import { redirect } from "next/navigation";
import { ArrowRight } from "reicon-react/icons/ArrowRight";
import { Lock } from "reicon-react/icons/Lock";

import { adminFieldClassName, adminLabelClassName } from "@/shared/ui/admin-styles";
import { ADMIN_HOME_PATH, ADMIN_LOGIN_API_PATH, adminReturnTo } from "@/shared/lib/admin-routes";
import { getAdminPageSession } from "@/server/admin/page-auth";
import { adminConfig } from "@/server/admin/session";
import { cn } from "@/shared/lib/utils";
import { Card } from "@/shared/ui/card";
import { FoodleButton } from "@/shared/ui/foodle-button";
import {
  foodleHeaderLogoImageClassName, foodlePageClassName, foodleShellClassName, journalBodyClassName,
  journalCardClassName, journalPageClassName,
} from "@/shared/ui/foodle-layout";

export const dynamic = "force-dynamic";
export const metadata = { title: "로그인" };

export default async function AdminLoginPage({ searchParams }: {
  searchParams: Promise<{ next?: string | string[]; error?: string | string[] }>;
}) {
  const query = await searchParams;
  const next = adminReturnTo(query.next);
  const configured = Boolean(adminConfig());

  if (await getAdminPageSession()) redirect(next);

  const error = !configured ? "관리자 로그인을 사용할 수 없습니다."
    : query.error === "invalid" ? "비밀번호가 올바르지 않습니다."
    : query.error === "rate" ? "로그인 시도 한도에 도달했습니다. 잠시 후 다시 시도하세요."
    : null;
  const action = next === ADMIN_HOME_PATH ? ADMIN_LOGIN_API_PATH
    : `${ADMIN_LOGIN_API_PATH}?${new URLSearchParams({ next })}`;

  return (
    <div className={foodleShellClassName}>
      <main className={cn(foodlePageClassName, journalPageClassName, journalBodyClassName, "max-w-[38rem]")}>
        <Image src="/foodle-art/logo.webp" alt="푸들 Foodle" width={142} height={104} priority className={foodleHeaderLogoImageClassName} />
        <Card className={cn(journalCardClassName, "mx-auto w-full max-w-md gap-4 border-0 p-4 sm:p-6")}>
          <div className="grid justify-items-center gap-3 text-center">
            <Image src="/foodle-art/chef-welcome.webp" alt="" width={450} height={561} className="h-auto w-24 sm:w-28" />
            <h1 className="flex items-center gap-2 font-brand text-xl/[1.2] font-extrabold sm:text-2xl/[1.2]">
              <Lock weight="Filled" aria-hidden="true" className="size-6 shrink-0" /> Foodle 관리자 로그인
            </h1>
          </div>
          <form action={action} method="post" className="grid gap-4">
            <input type="hidden" name="next" value={next} />
            <div className="grid gap-2">
              <label htmlFor="admin-password" className={adminLabelClassName}>비밀번호</label>
              <input
                id="admin-password"
                type="password"
                name="password"
                autoComplete="current-password"
                required
                disabled={!configured}
                aria-invalid={query.error === "invalid" || undefined}
                aria-describedby={error ? "admin-login-error" : undefined}
                className={adminFieldClassName}
              />
            </div>
            {error && <p id="admin-login-error" role="alert" className="text-sm text-destructive">{error}</p>}
            <FoodleButton appearance="cocoa" type="submit" size="large" className="w-full" disabled={!configured}>
              로그인 <ArrowRight weight="Filled" aria-hidden="true" />
            </FoodleButton>
          </form>
        </Card>
      </main>
    </div>
  );
}
