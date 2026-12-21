import "server-only";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { MAX_REGENERATION_SEED } from "@/entities/puzzle/model/blueprint";
import { getPublicationDiagnostics } from "@/server/authoring/menu-planning";
import { PuzzleReviewError, updatePuzzleReview } from "@/server/authoring/puzzle-review";
import { checkPuzzleAssets, getPuzzleReviewImages } from "@/server/authoring/puzzle-review-detail";
import { authoringDateSchema } from "@/server/authoring/recipe-contract";
import { db } from "@/server/db/client";

import { readAdminBody, withAdminSession } from "./http";

const date = { date: authoringDateSchema };
const edit = { ...date, version: z.uuid().nullable() };
const comboKey = z.string().regex(/^[a-f0-9]{64}$/);
const bodySchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.enum(["hold", "confirm", "restore", "repairMissing", "resume"]), ...edit }),
  z.strictObject({ action: z.literal("replaceImage"), ...edit, comboKey }),
  z.strictObject({ action: z.literal("regenerate"), ...edit, blueprint: z.json(), seed: z.int().min(0).max(MAX_REGENERATION_SEED) }),
  z.strictObject({ action: z.literal("checkAssets"), ...date, comboKey: comboKey.optional() }),
]);

function invalidRequest() {
  return Response.json({ error: { code: "invalid_request" } }, { status: 400 });
}

export function readAdminPuzzleReview(request: NextRequest) {
  return withAdminSession(request, async () => {
    const date = authoringDateSchema.safeParse(request.nextUrl.searchParams.get("date"));
    if (!date.success) return invalidRequest();
    if (request.nextUrl.searchParams.get("view") === "diagnostics") {
      return Response.json(await getPublicationDiagnostics(db, date.data));
    }
    const { combinations, failure, visualReviewReason } = await getPuzzleReviewImages(db, date.data);
    return Response.json({ combinations, ...(visualReviewReason && { failure, visualReviewReason }) });
  });
}

export function updateAdminPuzzleReview(request: NextRequest) {
  return withAdminSession(request, async () => {
    let payload: unknown;
    try {
      payload = JSON.parse(await readAdminBody(request, "application/json") ?? "");
    } catch {
      return invalidRequest();
    }
    const parsed = bodySchema.safeParse(payload);
    if (!parsed.success) return invalidRequest();
    const input = parsed.data;
    if (input.action === "checkAssets") {
      return Response.json({ checked: await checkPuzzleAssets(db, input.date, input.comboKey) });
    }

    try {
      await updatePuzzleReview(db, input.date, input.version, input);
      return Response.json({ ok: true });
    } catch (error) {
      if (!(error instanceof PuzzleReviewError)) throw error;
      return Response.json({ error: { code: error.code } }, { status: 409 });
    }
  });
}
