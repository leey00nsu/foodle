import { redirect } from "next/navigation";
import { ChevronLeft } from "reicon-react/icons/ChevronLeft";
import { ChevronRight } from "reicon-react/icons/ChevronRight";
import { Inbox } from "reicon-react/icons/Inbox";

import { AdminPageHeader } from "@/features/admin-shell/admin-page-header";
import { requireAdminPageSession } from "@/server/admin/page-auth";
import { db } from "@/server/db/client";
import { getResultFeedbackPage } from "@/server/feedback/feedback-service";
import { ADMIN_FEEDBACK_PATH } from "@/shared/lib/admin-routes";
import { koreanKstTimestamp } from "@/shared/lib/kst-timestamp";
import { cn } from "@/shared/lib/utils";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { foodleResultPanelClassName } from "@/shared/ui/foodle-layout";

export const metadata = { title: "접수 의견" };

function feedbackPagePath(page: number) {
  return page === 1 ? ADMIN_FEEDBACK_PATH : `${ADMIN_FEEDBACK_PATH}?page=${page}`;
}

export default async function AdminFeedbackPage({ searchParams }: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  await requireAdminPageSession();

  const { page: pageParam } = await searchParams;
  const requestedPage = typeof pageParam === "string" && /^-?\d+$/.test(pageParam) ? Number(pageParam) : 1;
  const { page, pageCount, entries } = await getResultFeedbackPage(db, requestedPage);
  if (pageParam !== undefined && pageParam !== String(page)) {
    redirect(feedbackPagePath(page));
  }

  return (
    <>
      <AdminPageHeader title="접수 의견" icon={<Inbox weight="Filled" aria-hidden="true" />} />
      {entries.length === 0 ? (
        <p className={foodleResultPanelClassName}>아직 접수된 의견이 없어요.</p>
      ) : (
        <ol role="list" className="grid min-w-0 gap-2.5">
          {entries.map(({ id, puzzleDate, menuName, menuNameEn, message, receivedAt }) => (
            <li key={id} className={cn(foodleResultPanelClassName, "grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:gap-4")}>
              <div className="min-w-0 wrap-anywhere">
                <h2 className="font-brand text-base font-extrabold">
                  <time dateTime={puzzleDate}>{puzzleDate}</time> · {menuName}
                </h2>
                {menuNameEn && menuNameEn !== menuName && <p lang="en" className="text-sm text-[#644131]">{menuNameEn}</p>}
                <p className="mt-1 text-xs font-medium text-[#644131]">
                  <time dateTime={receivedAt.toISOString()}>{koreanKstTimestamp.format(receivedAt)} KST</time> 접수
                </p>
              </div>
              <p className="min-w-0 wrap-anywhere whitespace-pre-wrap">{message}</p>
            </li>
          ))}
        </ol>
      )}
      {pageCount > 1 && (
        <nav aria-label="접수 의견 페이지" className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
          {page > 1 && (
            <FoodleButton asChild appearance="cream" className="col-start-1 row-start-1 justify-self-end">
              <a href={feedbackPagePath(page - 1)} rel="prev"><ChevronLeft weight="Filled" aria-hidden="true" />이전</a>
            </FoodleButton>
          )}
          <span className="col-start-2 row-start-1 px-1 text-center text-sm font-bold" aria-current="page">
            <span className="sr-only">페이지 </span>{page} / {pageCount}
          </span>
          {page < pageCount && (
            <FoodleButton asChild appearance="cream" className="col-start-3 row-start-1 justify-self-start">
              <a href={feedbackPagePath(page + 1)} rel="next">다음<ChevronRight weight="Filled" aria-hidden="true" /></a>
            </FoodleButton>
          )}
        </nav>
      )}
    </>
  );
}
