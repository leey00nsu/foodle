import { createStore } from "zustand/vanilla";

import type { PuzzleProgress } from "@/entities/puzzle/model/contracts";

import type { AvailableToday, PlaySource } from "../api/play-requests";
import { applyCookError, restorePlay, type Draft, type PlaySession } from "./play-state";

type PlayUi = Omit<PlaySession, "progress" | "error">;
type PlayState = PlayUi & { source?: PlaySource };

function playUi({ selections, recovery, request, attemptResultId }: PlaySession): PlayUi {
  return { selections, recovery, request, attemptResultId };
}

export function createPlayStore() {
  const store = createStore<PlayState>(() => ({ selections: [] }));

  return Object.assign(store, {
    restore(snapshot: AvailableToday, draft: Draft, recoveryMode?: "manual" | "lookup-only", confirmedId?: string) {
      const current = store.getState();
      if (current.source === snapshot.source) return;
      const { source, today } = snapshot;
      let next = restorePlay(today, draft);
      if (recoveryMode === "manual" && next.recovery) {
        next = applyCookError(next, {
          kind: "uncertain", messageKey: "uncertain",
        });
      }
      if (recoveryMode === "lookup-only" && next.request) next.request.lookupOnly = true;
      const previous = current.source;
      if (previous?.date === source.date && previous.puzzleId === source.puzzleId
        && previous.session === source.session && previous.mode === source.mode && !today.progress.completed) {
        const feedbackId = confirmedId ?? current.attemptResultId;
        if (feedbackId === today.progress.attempts.at(-1)?.submissionId) next.attemptResultId = feedbackId;
      }
      store.setState({ ...playUi(next), source }, true);
      return next;
    },
    transition(source: PlaySource, progress: PuzzleProgress, update: (session: PlaySession) => PlaySession) {
      const current = store.getState();
      if (current.source !== source) return;
      const { source: _source, ...ui } = current;
      const before: PlaySession = { ...ui, progress };
      const next = update(before);
      if (next === before) return;
      store.setState(playUi(next));
      return next;
    },
  });
}

export type PlayStore = ReturnType<typeof createPlayStore>;
