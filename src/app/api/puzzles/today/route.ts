import { NextResponse } from "next/server";

import { db } from "@/db/client";
import {
  createSessionToken,
  SESSION_COOKIE_NAME,
} from "@/lib/session";
import { getTodayPuzzle } from "@/services/game-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const cookieHeader = request.headers.get("cookie") ?? "";
  const existingToken = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE_NAME}=`))
    ?.slice(SESSION_COOKIE_NAME.length + 1);
  const sessionToken = existingToken || createSessionToken();
  const payload = await getTodayPuzzle(db, sessionToken);
  const response = NextResponse.json(payload, {
    headers: { "Cache-Control": "private, no-store" },
  });

  if (!existingToken) {
    response.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 400,
    });
  }

  return response;
}
