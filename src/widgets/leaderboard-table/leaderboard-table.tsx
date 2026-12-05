import { Medal } from "reicon-react";

import type { DailyLeaderboard, LeaderboardEntry } from "@/entities/puzzle/model/leaderboard";
import { cn } from "@/shared/lib/utils";
import { Stars } from "@/entities/puzzle/ui/result-stars";

const formatCount = new Intl.NumberFormat("ko-KR");
const medalStyles: Partial<Record<number, string>> = {
  1: "border-[#c7831e] bg-[linear-gradient(#fff0a2,#ffd450)] text-[#85500e]",
  2: "border-[#8d9aa9] bg-[linear-gradient(#f9fbfc,#cbd6e1)] text-[#425568]",
  3: "border-[#b36e43] bg-[linear-gradient(#ffdfc1,#ecaa7b)] text-[#803d26]",
};

function RankRow({ entry, mine }: { entry: LeaderboardEntry; mine?: boolean }) {
  const medalStyle = medalStyles[entry.rank];
  return (
    <tr className="data-mine:bg-[#ffe59d] data-mine:text-[#562a15]" data-mine={mine || undefined}>
      <td>
        <span className="inline-flex items-center gap-[.26em] font-extrabold">
          {medalStyle && (
            <span className={cn("inline-grid size-[1.4rem] flex-none place-items-center rounded-[50%] border [box-shadow:inset_0_1px_#ffffffb5] [&>svg]:size-[.85rem]", medalStyle)} aria-hidden="true">
              <Medal weight="Filled" />
            </span>
          )}
          {formatCount.format(entry.rank)}위
        </span>
      </td>
      <th scope="row">{entry.nickname}{mine && <span className="mx-[.28em] my-[.12em] inline-block rounded-[999px] bg-[#893619] px-[.4em] py-[.08em] text-[.82em] whitespace-nowrap text-[#fff9ec]">내 순위</span>}</th>
      <td>{entry.attempts}회</td>
      <td><Stars count={entry.stars} variant="leaderboard" /></td>
    </tr>
  );
}

export function LeaderboardTable({ data, caption }: {
  data: Pick<DailyLeaderboard, "registeredCount" | "entries" | "myEntry">;
  caption: string;
}) {
  const mine = data.myEntry;
  const hidden = data.registeredCount - data.entries.length;
  return (
    <div className="leaderboard-table-clip min-w-0 overflow-hidden rounded-[.95rem] border border-[#edd3b6] bg-[#fffbf4]">
      <table className="foodle-rank-table w-full table-fixed border-spacing-0 text-[clamp(.72rem,2.3vw,.88rem)] tabular-nums [&_:is(th,td)]:px-[.2rem] [&_:is(th,td)]:py-[.44rem] [&_:is(th,td)]:text-center [&_:is(th,td)]:wrap-anywhere">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-[#f4e4d0] text-[#573426]">
          <tr><th className="w-1/5" scope="col">순위</th><th scope="col">닉네임</th><th className="w-[14%]" scope="col">시도</th><th className="w-[24%]" scope="col">획득 별</th></tr>
        </thead>
        <tbody className="[&_:is(th,td)]:border-t [&_:is(th,td)]:border-[#f0dfcc]">
          {data.entries.map((entry, index) => <RankRow key={index} entry={entry} mine={index === mine?.topIndex} />)}
          {hidden > 0 && (
            <tr className="text-[#78523d]"><td colSpan={4}>상위 {data.entries.length}명 표시 · 나머지 {formatCount.format(hidden)}명</td></tr>
          )}
          {mine?.topIndex === null && <RankRow entry={mine} mine />}
        </tbody>
      </table>
    </div>
  );
}
