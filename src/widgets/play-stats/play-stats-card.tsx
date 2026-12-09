import { useFormatter, useTranslations } from "next-intl";
import { useId } from "react";
import { Users } from "reicon-react";

import { LEADERBOARD_PERCENT_DECIMAL_PLACES, type DailyPlayStats } from "@/entities/puzzle/model/leaderboard";
import { cn } from "@/shared/lib/utils";
import { leaderboardHeadingClassName, leaderboardMessageClassName, leaderboardPanelClassName } from "@/shared/ui/foodle-layout";
import { Skeleton } from "@/shared/ui/skeleton";

const percentFormat = {
  style: "percent",
  minimumFractionDigits: LEADERBOARD_PERCENT_DECIMAL_PLACES,
  maximumFractionDigits: LEADERBOARD_PERCENT_DECIMAL_PLACES,
} as const;

const statsBodyClassName = "mt-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] items-center gap-[clamp(.62rem,2.5vw,1.35rem)] [@media(max-width:570px)]:grid-cols-[1fr]";
const statsSummaryGridClassName = "m-0 grid grid-cols-2 gap-[.45rem] text-center";
const statsSummaryClassName = "grid gap-[.15rem] rounded-[.82rem] border border-[#eed7bf] bg-[linear-gradient(#fff9f2,#f9eddc)] px-[.2rem] py-[.45rem] [&>dt]:text-[.75rem] [&>dt]:font-[750] [&>dt]:text-[#694638] [&>dd]:m-0 [&>dd]:wrap-anywhere [&>dd]:text-[clamp(1rem,3.3vw,1.45rem)] [&>dd]:font-[850] [&>dd]:text-[#50271e]";

type PlayStatsState =
  | { status: "loading" | "unavailable" | "error" }
  | { status: "ready"; stats: DailyPlayStats };

export function PlayStatsCard({ state, variant = "daily" }: {
  state: PlayStatsState;
  variant?: "daily" | "archive";
}) {
  const t = useTranslations("Ranking");
  const headingId = useId();
  const Heading = variant === "archive" ? "h3" : "h2";
  return (
    <section
      className={cn(leaderboardPanelClassName, "min-h-[10.5rem] border-[#ecd2ba] bg-[#fff9ef] [@media(max-width:570px)]:min-h-[15.5rem]")}
      aria-labelledby={headingId}
      aria-busy={state.status === "loading"}
    >
      <Heading id={headingId} className={cn(leaderboardHeadingClassName, "[&>svg]:text-[#8e4130]")}><Users weight="Filled" aria-hidden="true" /> {t(variant === "archive" ? "archiveStatsTitle" : "statsTitle")}</Heading>
      {state.status === "ready" ? (
        <StatsBreakdown
          stats={state.stats}
          emptyLabel={t(variant === "archive" ? "noArchiveCompletions" : "noCompletions")}
        />
      ) : state.status === "loading" ? (
        <div className={statsBodyClassName} aria-hidden="true">
          <div className={statsSummaryGridClassName}>
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
          <div className="grid gap-3">
            {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-2.5 rounded-full" />)}
          </div>
        </div>
      ) : (
        <p className={leaderboardMessageClassName}>{t(state.status === "error" ? "statsError" : "unavailable")}</p>
      )}
    </section>
  );
}

function StatsBreakdown({ stats, emptyLabel }: { stats: DailyPlayStats; emptyLabel: string }) {
  const t = useTranslations("Ranking");
  const format = useFormatter();
  if (!stats.completed) return <p className={leaderboardMessageClassName} role="status">{emptyLabel}</p>;

  const distribution = [
    [1, stats.distribution.firstTry],
    [2, stats.distribution.secondTry],
    [3, stats.distribution.thirdTry],
    [null, stats.distribution.failed],
  ] as const;

  return (
    <div className={statsBodyClassName}>
      <dl className={statsSummaryGridClassName}>
        <div className={statsSummaryClassName}><dt>{t("participatingChefs")}</dt><dd>{t("chefCount", { count: stats.completed })}</dd></div>
        <div className={statsSummaryClassName}><dt>{t("overallRate")}</dt><dd>{stats.successRate === null ? "—" : format.number(stats.successRate / 100, percentFormat)}</dd></div>
      </dl>
      <ul className="m-0 grid list-none gap-[.26rem] p-0">
        {distribution.map(([tries, count]) => {
          const share = count / stats.completed;
          return (
            <li className="group/distribution grid grid-cols-[4.2em_minmax(0,1fr)_4.4em] items-center gap-[.36rem] text-[.76rem] font-[750] text-[#57392e] tabular-nums" key={tries ?? "failure"} data-failed={tries === null}>
              <span>{tries === null ? t("failed") : t("successOnTry", { count: tries })}</span>
              <span className="block h-[.53rem] rounded-[999px] bg-[#ecded1]" aria-hidden="true">
                <span className="block h-full rounded-[999px] bg-[linear-gradient(#9cc971,#65994e)] group-data-[failed=true]/distribution:bg-[linear-gradient(#eb9b95,#c96869)]" style={{ width: `${share * 100}%` }} />
              </span>
              <span className="text-right">{format.number(share, percentFormat)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
