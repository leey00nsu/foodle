import "server-only";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { MENU_NAME_MAX_LENGTH } from "@/entities/puzzle/model/menu-calendar";
import { AuthoringInputError, retryPuzzleAuthoring } from "@/server/authoring/authoring-service";
import {
  commitMenuSelection, fillMenuPlanningHorizon, MenuPlanningError, proposeMenuEdit, retryUnplannedMenu,
} from "@/server/authoring/menu-planning";
import { OpenAIRecipeError } from "@/server/authoring/openai-recipe";
import { switchStartedPuzzleMenu } from "@/server/authoring/puzzle-review";
import { authoringDateSchema } from "@/server/authoring/recipe-contract";
import { db } from "@/server/db/client";
import { toKstDate } from "@/shared/lib/kst-date";

import { readAdminBody, withAdminSession } from "./http";
import { readMenuPreview, signMenuPreview } from "./menu-recommendation-preview";

// Leave room for the next revision in the PostgreSQL integer column.
const MAX_EDITABLE_MENU_REVISION = 2_147_483_646;
const MAX_SIGNED_MENU_PREVIEW_LENGTH = 8_192;

const edit = { date: authoringDateSchema, revision: z.int().min(0).max(MAX_EDITABLE_MENU_REVISION) };
const replacement = { replaceStarted: z.boolean().optional(), reviewVersion: z.uuid().nullable().optional() };
const bodySchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("fill") }),
  z.strictObject({ action: z.literal("fillDate"), date: authoringDateSchema }),
  z.strictObject({ action: z.literal("recommend"), ...edit, ...replacement }),
  z.strictObject({
    action: z.literal("saveRecommendation"), ...edit, ...replacement, preview: z.string().min(1).max(MAX_SIGNED_MENU_PREVIEW_LENGTH),
  }),
  z.strictObject({
    action: z.literal("saveDirect"), ...edit, ...replacement, menuName: z.string().min(1).max(MENU_NAME_MAX_LENGTH),
  }),
  z.strictObject({ action: z.literal("retryAuthoring"), date: authoringDateSchema }),
]);

const errorStatus: Record<MenuPlanningError["code"], number> = {
  invalid_request: 400,
  date_started: 409,
  authoring_started: 409,
  revision_conflict: 409,
  duplicate_menu: 409,
  menu_unavailable: 409,
  recommendation_failed: 502,
  preview_invalid: 409,
  recipe_not_eligible: 422,
};

export function updateAdminMenuPlanning(request: NextRequest) {
  return withAdminSession(request, async (session) => {
    const serialized = await readAdminBody(request, "application/json");
    let payload: unknown;
    try {
      payload = JSON.parse(serialized ?? "");
    } catch {
      return Response.json({ error: { code: "invalid_request" } }, { status: 400 });
    }
    const parsed = bodySchema.safeParse(payload);
    if (!parsed.success) return Response.json({ error: { code: "invalid_request" } }, { status: 400 });
    const body = parsed.data;

    try {
      switch (body.action) {
        case "fill":
          return Response.json({ filled: await fillMenuPlanningHorizon(db, undefined, { retryFailures: true }) });
        case "fillDate":
          await retryUnplannedMenu(db, body.date);
          break;
        case "recommend":
        case "saveRecommendation":
        case "saveDirect": {
          const scope = {
            date: body.date, revision: body.revision,
            replaceStarted: body.replaceStarted ?? false, reviewVersion: body.reviewVersion ?? null,
          };
          if (body.action === "recommend") {
            const source = await proposeMenuEdit(db, scope);
            const preview = await signMenuPreview(session.id, scope, source);
            return Response.json({ recommendation: { preview, name: source.menuName, nameEn: source.menuNameEn, category: source.category }, revision: body.revision });
          }
          const source = body.action === "saveDirect"
            ? await proposeMenuEdit(db, { ...scope, menuName: body.menuName })
            : await readMenuPreview(body.preview, session.id, scope);
          if (!source) throw new MenuPlanningError("preview_invalid");
          await commitMenuSelection(db, body.date, body.revision, source,
            body.action === "saveDirect" ? "direct" : "recommended", undefined,
            scope.replaceStarted ? (tx, input) => switchStartedPuzzleMenu(tx, { ...input, version: scope.reviewVersion }) : undefined);
          break;
        }
        case "retryAuthoring": {
          if (body.date < toKstDate(new Date())) throw new MenuPlanningError("date_started");
          const result = await retryPuzzleAuthoring(db, body.date, { fixedMenuOnly: true });
          if (result.status === "failed") throw new MenuPlanningError("authoring_started");
          break;
        }
      }
      return Response.json({ ok: true });
    } catch (error) {
      if (error instanceof MenuPlanningError) {
        return Response.json({ error: { code: error.code } }, { status: errorStatus[error.code] });
      }
      if (error instanceof OpenAIRecipeError) {
        return Response.json({ error: { code: "recommendation_failed" } }, { status: 502 });
      }
      if (error instanceof AuthoringInputError) {
        return Response.json({ error: { code: error.code } }, { status: 409 });
      }
      throw error;
    }
  });
}
