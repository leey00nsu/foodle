import { and, eq, sql } from "drizzle-orm";

import { DAILY_LEADERBOARD_LIMIT, LEADERBOARD_PERCENT_DECIMAL_PLACES, type DailyLeaderboard, type LeaderboardEntry } from "@/entities/puzzle/model/leaderboard";
import { MAX_ATTEMPTS } from "@/entities/puzzle/model/game-rules";
import type { FoodleDatabase } from "@/server/db/client";
import { cookAttempts, dailyPuzzles, gameSessions, leaderboardEntries } from "@/server/db/schema";

type LeaderboardRow = {
  completed: number;
  first_try: number;
  second_try: number;
  third_try: number;
  failed: number;
} & ({
  position: null;
  registered_count: null;
} | {
  rank: number;
  nickname: string;
  attempts: number;
  stars: number;
  position: number;
  registered_count: number;
  mine: boolean;
});

const percentPrecision = 10 ** LEADERBOARD_PERCENT_DECIMAL_PLACES;

export async function getLeaderboard(
  database: Pick<FoodleDatabase, "execute">, date: string, tokenHash?: string,
): Promise<DailyLeaderboard | null> {
  // Keep the aggregate, top entries and private row on one PostgreSQL snapshot.
  const { rows } = await database.execute<LeaderboardRow>(sql`
    with puzzle as (
      select id from ${dailyPuzzles} where puzzle_date = ${date} and status = 'published' for share
    ), completed_sessions as (
      select s.id, s.token_hash, s.success, s.attempt_count, s.stars, s.updated_at, s.play_mode
      from ${gameSessions} s join puzzle p on p.id = s.puzzle_id
      where s.completed
    ), stats as (
      select count(*)::int as completed,
        count(*) filter (where success and attempt_count = 1)::int as first_try,
        count(*) filter (where success and attempt_count = 2)::int as second_try,
        count(*) filter (where success and attempt_count = 3)::int as third_try,
        count(*) filter (where not success)::int as failed
      from completed_sessions
    ), registered_sessions as (
      select s.id, s.token_hash, s.attempt_count, s.stars, e.nickname,
        coalesce(a.submitted_at, a.created_at, s.updated_at) as accepted_at
      from completed_sessions s join ${leaderboardEntries} e on e.session_id = s.id
      left join ${cookAttempts} a on a.session_id = s.id and a.attempt_number = s.attempt_count
      where s.play_mode = 'daily'
    ), ranked as (
      select rank() over (order by attempt_count, accepted_at)::int as rank,
        row_number() over (order by attempt_count, accepted_at, id)::int as position,
        count(*) over ()::int as registered_count,
        nickname, attempt_count as attempts, stars,
        coalesce(token_hash = ${tokenHash ?? null}, false) as mine
      from registered_sessions
    )
    select stats.*, ranked.*
    from puzzle cross join stats
    left join ranked on ranked.position <= ${DAILY_LEADERBOARD_LIMIT} or ranked.mine
    order by ranked.position
  `);
  const first = rows[0];
  if (!first) return null;

  const { completed, first_try, second_try, third_try, failed } = first;
  const successful = first_try + second_try + third_try;
  const entries: LeaderboardEntry[] = [];
  let myEntry: DailyLeaderboard["myEntry"] = null;
  for (const row of rows) {
    if (row.position === null) break;
    const entry = { rank: row.rank, nickname: row.nickname, attempts: row.attempts, stars: row.stars };
    const inTop = row.position <= DAILY_LEADERBOARD_LIMIT;
    if (inTop) entries.push(entry);
    if (row.mine) myEntry = { ...entry, topIndex: inTop ? row.position - 1 : null };
  }

  return {
    date,
    stats: {
      completed,
      successRate: completed
        ? Math.round(successful * (100 * percentPrecision) / completed) / percentPrecision
        : null,
      distribution: { firstTry: first_try, secondTry: second_try, thirdTry: third_try, failed },
    },
    registeredCount: first.registered_count ?? 0,
    entries,
    myEntry,
  };
}

export async function registerForLeaderboard(
  database: FoodleDatabase, date: string, puzzleId: string, tokenHash: string, nickname: string,
) {
  return database.transaction(async (tx) => {
    const [puzzle] = await tx.select({ id: dailyPuzzles.id })
      .from(dailyPuzzles)
      .where(and(eq(dailyPuzzles.puzzleDate, date), eq(dailyPuzzles.status, "published")))
      .for("share");
    if (!puzzle || puzzle.id !== puzzleId) return "REGISTRATION_CLOSED";

    const [session] = await tx.select({ id: gameSessions.id })
      .from(gameSessions)
      .where(and(
        eq(gameSessions.puzzleId, puzzle.id),
        eq(gameSessions.tokenHash, tokenHash),
        eq(gameSessions.completed, true),
        eq(gameSessions.playMode, "daily"),
        eq(gameSessions.success, true),
        sql`${gameSessions.attemptCount} between 1 and ${MAX_ATTEMPTS} and ${gameSessions.stars} is not null`,
      ))
      .for("share");
    if (!session) return "REGISTRATION_INELIGIBLE";

    await tx.insert(leaderboardEntries).values({ sessionId: session.id, nickname })
      .onConflictDoNothing({ target: leaderboardEntries.sessionId });
    const data = await getLeaderboard(tx, date, tokenHash);
    if (!data?.myEntry) throw new Error("Registration could not be read back");
    return data;
  });
}
