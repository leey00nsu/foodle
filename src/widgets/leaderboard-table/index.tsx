import { Medal } from "reicon-react";

import type { DailyLeaderboard, LeaderboardEntry } from "@/entities/puzzle";
import { Stars } from "@/shared/ui/result-stars";

const formatCount = new Intl.NumberFormat("ko-KR");
const medalColors = [undefined, "gold", "silver", "bronze"];

function RankRow({ entry, mine }: { entry: LeaderboardEntry; mine?: boolean }) {
  const medalColor = medalColors[entry.rank];
  return (
    <tr data-mine={mine || undefined}>
      <td>
        <span className="foodle-rank-position">
          {medalColor && (
            <span className={`leaderboard-rank-medal leaderboard-rank-medal--${medalColor}`} aria-hidden="true">
              <Medal weight="Filled" />
            </span>
          )}
          {formatCount.format(entry.rank)}위
        </span>
      </td>
      <th scope="row">{entry.nickname}{mine && <span className="foodle-my-rank-label">내 순위</span>}</th>
      <td>{entry.attempts}회</td>
      <td><Stars count={entry.stars} /></td>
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
    <div className="leaderboard-table-clip">
      <table className="foodle-rank-table">
        <caption className="sr-only">{caption}</caption>
        <thead><tr><th scope="col">순위</th><th scope="col">닉네임</th><th scope="col">시도</th><th scope="col">획득 별</th></tr></thead>
        <tbody>
          {data.entries.map((entry, index) => <RankRow key={index} entry={entry} mine={index === mine?.topIndex} />)}
          {hidden > 0 && (
            <tr className="foodle-rank-omitted"><td colSpan={4}>상위 {data.entries.length}명 표시 · 나머지 {formatCount.format(hidden)}명</td></tr>
          )}
          {mine?.topIndex === null && <RankRow entry={mine} mine />}
        </tbody>
      </table>
    </div>
  );
}
