import { sql, type SQL } from "drizzle-orm";

import type { FoodleDatabase } from "@/server/db/client";
import { puzzleReserves as slots } from "@/server/db/schema";

export type QualitySummary = {
  grade: "PASS" | "WARNING" | "REWORK" | "PENDING";
  attempt: 0 | 1;
  reason: string | null;
  rejections: { attempt: 0 | 1; reason: string; correction: string | null }[];
  reassessment: "selected" | "unresolved" | "missing_evidence" | null;
  candidates: {
    selected: boolean;
    defectsResolved: boolean;
    resolution: string;
    total: number | null;
    visibility: number | null;
  }[];
};

// Extract only display fields in PostgreSQL. Both the live review and the displaced
// job can contain entire generation snapshots, request bodies and provider receipts.
export function qualityProjection(input: SQL, detailed: boolean) {
  const history = detailed ? sql`jsonb_build_object(
    'rejections', (select coalesce(jsonb_agg(jsonb_build_object(
      'attempt', case when rejected->>'attempt' = '1' then 1 else 0 end,
      'reason', rejected #>> '{verdict,reason}',
      'correction', rejected #>> '{verdict,correction}'
    ) order by position), '[]'::jsonb)
    from jsonb_array_elements(
      (case when jsonb_typeof(v->'priorRejections') = 'array' then v->'priorRejections' else '[]'::jsonb end)
      || (case when v->'rejection' is not null then jsonb_build_array(v->'rejection') else '[]'::jsonb end)
    ) with ordinality as history(rejected, position)),
    'candidates', (select coalesce(jsonb_agg(jsonb_build_object(
      'selected', coalesce(candidate->>'generationId' = v #>> '{reassessment,winner}', false),
      'defectsResolved', candidate->>'defectsResolved' = 'true',
      'resolution', candidate->>'resolution',
      'total', case when jsonb_typeof(candidate #> '{verdict,assessment,total}') = 'number'
        then candidate #> '{verdict,assessment,total}' end,
      'visibility', case when jsonb_typeof(candidate #> '{verdict,assessment,evidence,scores,visibility}') = 'number'
        then candidate #> '{verdict,assessment,evidence,scores,visibility}' end
    ) order by position), '[]'::jsonb)
    from jsonb_array_elements(case when jsonb_typeof(v #> '{reassessment,candidates}') = 'array'
      then v #> '{reassessment,candidates}' else '[]'::jsonb end) with ordinality as comparison(candidate, position))
  )` : sql`jsonb_build_object('rejections', '[]'::jsonb, 'candidates', '[]'::jsonb)`;
  return sql<QualitySummary | null>`(select jsonb_build_object(
    'grade', case when v->>'stage' = 'remainder' and v #>> '{verdict,passed}' = 'true'
                    then coalesce(v #>> '{verdict,assessment,grade}', 'PASS')
                  when v->'rejection' is not null then 'REWORK' else 'PENDING' end,
    'attempt', case when v->>'attempt' = '1' then 1 else 0 end,
    'reason', coalesce(v #>> '{verdict,reason}', v #>> '{rejection,verdict,reason}'),
    'reassessment', v #>> '{reassessment,reason}'
  ) || ${history} from (select ${input} as v offset 0) as review where jsonb_typeof(v) = 'object')`;
}

export async function getReserveStock(database: FoodleDatabase) {
  const rows = await database.select({
    state: slots.state, reserved: sql<boolean>`${slots.reservedFor} is not null`,
    failures: slots.failures, failure: slots.failure, retryAt: slots.retryAt,
  }).from(slots).orderBy(slots.slot);
  return {
    available: rows.filter((row) => row.state === "ready" && !row.reserved).length,
    reserved: rows.filter((row) => row.reserved).length,
    preparing: rows.filter((row) => row.state === "preparing").length,
    empty: rows.filter((row) => row.state === "empty").length,
    issues: rows.flatMap(({ failures, failure, retryAt }) => failures ? [{ failures, failure, retryAt }] : []),
  };
}
