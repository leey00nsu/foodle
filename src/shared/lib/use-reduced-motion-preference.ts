"use client";

import { useSyncExternalStore } from "react";

const query = "(prefers-reduced-motion: reduce)";

function subscribe(notify: () => void) {
  const preference = window.matchMedia(query);
  preference.addEventListener("change", notify);
  return () => preference.removeEventListener("change", notify);
}

function readPreference() {
  return window.matchMedia(query).matches;
}

export function useReducedMotionPreference() {
  return useSyncExternalStore(subscribe, readPreference, () => false);
}
