"use client";

import { useRef, useState } from "react";

import { PLAY_SCOPE_HEADER } from "@/entities/puzzle/model/play-scope";
import {
  RESULT_FEEDBACK_MAX_LENGTH,
  type ResultFeedbackErrorCode,
  type ResultFeedbackInput,
  type ResultFeedbackReceipt,
} from "@/entities/puzzle/model/result-feedback";
import { JsonHttpError, postJson } from "@/shared/api/request-json";

type FeedbackTarget = { puzzleId: string; playScope: string | null };
type FeedbackStatus = "idle" | "sending" | "received" | ResultFeedbackErrorCode;
type Draft = { scope?: string; message: string; request?: ResultFeedbackInput; status: FeedbackStatus };

const REQUEST_TIMEOUT_MS = 8_000;
const emptyDraft: Draft = { message: "", status: "idle" };

function failureStatus(failure: unknown): ResultFeedbackErrorCode {
  const code = failure instanceof JsonHttpError ? failure.code : undefined;
  switch (code) {
    case "INVALID_FEEDBACK":
    case "SESSION_REQUIRED":
    case "FEEDBACK_INELIGIBLE":
      return code;
    default:
      return "FEEDBACK_UNAVAILABLE";
  }
}

export function useResultFeedback(target: FeedbackTarget | undefined) {
  const scope = target && `${target.puzzleId}:${target.playScope ?? ""}`;
  const [saved, setSaved] = useState(emptyDraft);
  const [openScope, setOpenScope] = useState<string>();
  const inFlight = useRef(new Set<string>());
  // During revalidation the target is absent. Reset the draft only once a different result is confirmed.
  if (scope && saved.scope !== scope) {
    setSaved({ ...emptyDraft, scope });
    setOpenScope(undefined);
  }

  const draft = scope === saved.scope ? saved : emptyDraft;
  const { message, status } = draft;
  const canSubmit = message.trim().length > 0 && message.length <= RESULT_FEEDBACK_MAX_LENGTH;

  function updateDraft(patch: Partial<Draft>, requestId?: string) {
    setSaved((current) => current.scope === scope && (requestId === undefined || current.request?.requestId === requestId)
      ? { ...current, ...patch }
      : current);
  }

  function changeMessage(text: string) {
    if (!scope || inFlight.current.has(scope)) return;
    updateDraft({ message: text, status: "idle" });
  }

  async function submit() {
    if (!target || !scope || !canSubmit || inFlight.current.has(scope)) return;

    inFlight.current.add(scope);
    const { puzzleId, playScope } = target;
    let requestId: string | undefined;
    try {
      const request = draft.request?.message === message
        ? draft.request
        : { puzzleId, message, requestId: window.crypto.randomUUID() };
      requestId = request.requestId;
      updateDraft({ request, status: "sending" });
      const { data } = await postJson<ResultFeedbackReceipt>("/api/feedback", request, {
        headers: playScope === null ? undefined : { [PLAY_SCOPE_HEADER]: playScope },
        timeoutMs: REQUEST_TIMEOUT_MS,
      });
      if (data?.ok !== true) throw new Error("Invalid result feedback receipt");
      updateDraft({ message: "", request: undefined, status: "received" }, requestId);
    } catch (failure) {
      updateDraft({ status: failureStatus(failure) }, requestId);
    } finally {
      inFlight.current.delete(scope);
    }
  }

  return {
    open: Boolean(scope && openScope === scope),
    setOpen: (open: boolean) => setOpenScope(open ? scope : undefined),
    message,
    status,
    canSubmit,
    changeMessage,
    submit,
  };
}
