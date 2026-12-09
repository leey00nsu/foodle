import { clearDates, toKstDate } from "@/shared/lib/kst-date";

import { parseCompletedRecord, type CompletedRecord } from "./history";

const legacyClearsKey = "foodle:clears";
const recordPrefix = "foodle:record:v1:";
export const historyChanged = "foodle:history-changed";

// Keep completions visible across in-app navigation when the browser refuses a write.
const unsaved = new Map<string, CompletedRecord>();

function readJson(value: string | null): unknown {
  if (value === null) return;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

export function saveCompletedRecord(record: CompletedRecord) {
  if (record.date > toKstDate(new Date())) return;
  const key = recordPrefix + record.puzzleId;
  const keepStored = (stored?: CompletedRecord) => {
    if (!stored || stored.puzzleId !== record.puzzleId || stored.date !== record.date) return false;
    // The anonymous cookie may expire independently from this browser's confirmed daily history.
    if (record.playMode === "archive") return true;
    return stored.playMode !== "archive";
  };
  try {
    const stored = parseCompletedRecord(readJson(window.localStorage.getItem(key)));
    if (keepStored(unsaved.get(record.puzzleId) ?? stored)) return;
    window.localStorage.setItem(key, JSON.stringify(record));
    unsaved.delete(record.puzzleId);
  } catch {
    if (keepStored(unsaved.get(record.puzzleId))) return;
    unsaved.set(record.puzzleId, record);
  }
  window.dispatchEvent(new Event(historyChanged));
}

export function readChefHistory(today: string) {
  const records = new Map(unsaved);
  let legacyClears: string[] = [];
  try {
    const storage = window.localStorage;
    legacyClears = clearDates(readJson(storage.getItem(legacyClearsKey)));
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (!key?.startsWith(recordPrefix)) continue;
      const record = parseCompletedRecord(readJson(storage.getItem(key)));
      if (record && key === recordPrefix + record.puzzleId && !records.has(record.puzzleId)) {
        records.set(record.puzzleId, record);
      }
    }
  } catch {
    // Storage may be unavailable even for reads.
  }
  return { today, legacyClears, records: [...records.values()].filter(({ date }) => date <= today) };
}

export function isHistoryStorageEvent(event: StorageEvent) {
  return event.key === null || event.key === legacyClearsKey || Boolean(event.key?.startsWith(recordPrefix));
}
