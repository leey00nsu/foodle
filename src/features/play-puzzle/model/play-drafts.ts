import type { CookSelection } from "@/entities/puzzle/model/contracts";
import { parseCalendarDate } from "@/shared/lib/kst-date";

import type { AvailableToday, CookTarget, PlaySource } from "../api/play-requests";
import { isSubmissionId, parseDraft, type Draft } from "./play-state";

const draftPrefix = "foodle:draft:";
const ownerPrefix = "foodle:draft-owner:v1:";

type DraftOwner = {
  session: string | null;
  submissionId?: string;
  selections?: CookSelection[];
  attemptsUsed: number;
  targetImageUrl: string;
};

export type PreviousCook = CookTarget & Pick<DraftOwner, "attemptsUsed" | "targetImageUrl">;

function suffix({ date, puzzleId, mode }: PlaySource) {
  return (mode === "archive" ? "archive:" : "") + date + ":" + puzzleId;
}

function parseOwner(value: unknown): DraftOwner | undefined {
  if (!value || typeof value !== "object") return;
  const owner = value as Partial<DraftOwner>;
  if ((owner.session === null || typeof owner.session === "string") && Number.isInteger(owner.attemptsUsed)
    && typeof owner.targetImageUrl === "string") return owner as DraftOwner;
}

export function createPlayDraftStorage(storage = () => window.localStorage) {
  const unsaved = new Map<string, unknown>();

  function read(key: string): unknown {
    if (unsaved.has(key)) return unsaved.get(key);
    try {
      return JSON.parse(storage().getItem(key) ?? "null");
    } catch {
      return null;
    }
  }

  function write(key: string, value: unknown) {
    try {
      storage().setItem(key, JSON.stringify(value));
      unsaved.delete(key);
    } catch {
      unsaved.set(key, value);
    }
  }

  return {
    restore({ source, today }: AvailableToday): Draft {
      const key = suffix(source);
      const owner = parseOwner(read(ownerPrefix + key));
      const draft = parseDraft(today.puzzle, read(draftPrefix + key));
      if (!owner?.session || owner.session === source.session) return draft;
      // A rollback can still verify the old ID by GET. A different known session drops the old draft.
      return { selections: [], recovery: source.session || !draft.recovery ? undefined : {
        submissionId: draft.recovery.submissionId,
      } };
    },
    save({ source, today }: AvailableToday, { selections, recovery }: Draft) {
      const key = suffix(source);
      const previous = parseOwner(read(ownerPrefix + key));
      const sameCommand = recovery && previous?.submissionId === recovery.submissionId;
      // Restoring a legacy ID must never give it ownership of this session's POST.
      const owner: DraftOwner = {
        session: source.session,
        targetImageUrl: today.puzzle.targetImageUrl,
        attemptsUsed: today.progress.attemptsUsed,
      };
      if (recovery) {
        owner.submissionId = recovery.submissionId;
        if (sameCommand && previous) {
          owner.session = previous.session;
          owner.attemptsUsed = previous.attemptsUsed;
          owner.selections = previous.selections;
        }
      }
      write(ownerPrefix + key, owner);
      write(draftPrefix + key, { selections, recovery });
    },
    rememberPost({ source, today }: AvailableToday, draft: Draft) {
      const key = suffix(source);
      const owner: DraftOwner = {
        session: source.session,
        submissionId: draft.recovery?.submissionId,
        selections: draft.recovery?.selections,
        attemptsUsed: today.progress.attemptsUsed,
        targetImageUrl: today.puzzle.targetImageUrl,
      };
      write(ownerPrefix + key, owner);
      write(draftPrefix + key, draft);
    },
    ownsPost({ source, today }: AvailableToday, recovery: NonNullable<Draft["recovery"]>) {
      const owner = parseOwner(read(ownerPrefix + suffix(source)));
      return Boolean(source.session && owner?.session === source.session && owner.submissionId === recovery.submissionId
        && owner.attemptsUsed === today.progress.attemptsUsed && !today.progress.pending
        && recovery.selections && JSON.stringify(owner.selections) === JSON.stringify(recovery.selections));
    },
    previousCooks(date: string): PreviousCook[] {
      const keys = new Set(unsaved.keys());
      try {
        const stored = storage();
        for (let index = 0; index < stored.length; index++) {
          const key = stored.key(index);
          if (key?.startsWith(ownerPrefix)) keys.add(key);
        }
      } catch {
        // Failed writes are kept for this app instance.
      }
      const cooks: PreviousCook[] = [];
      for (const key of keys) {
        if (!key.startsWith(ownerPrefix)) continue;
        const [oldDate, puzzleId, extra] = key.slice(ownerPrefix.length).split(":");
        if (extra !== undefined || !puzzleId || !Number.isFinite(parseCalendarDate(oldDate)) || oldDate >= date) continue;
        const owner = parseOwner(read(key));
        if (!owner || !isSubmissionId(owner.submissionId)) continue;
        cooks.push({ date: oldDate, puzzleId, session: owner.session, submissionId: owner.submissionId,
          attemptsUsed: owner.attemptsUsed, targetImageUrl: owner.targetImageUrl });
      }
      return cooks;
    },
    retire(target: CookTarget) {
      const key = suffix(target);
      const owner = parseOwner(read(ownerPrefix + key));
      if (owner?.submissionId !== target.submissionId) return;
      write(ownerPrefix + key, { ...owner, submissionId: undefined, selections: undefined });
      const draft = read(draftPrefix + key) as Partial<Draft> | null;
      if (draft?.recovery?.submissionId === target.submissionId) {
        write(draftPrefix + key, { selections: draft.selections });
      }
    },
  };
}

export type PlayDraftStorage = ReturnType<typeof createPlayDraftStorage>;
