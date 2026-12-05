"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

const WELCOME_KEY = "foodle:onboarding:v1";
const WelcomePending = createContext(false);
const WelcomeActions = createContext<{ deferWelcome: () => void; completeWelcome: () => void } | null>(null);

export function WelcomeProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState(false);
  const [actions] = useState(() => ({
    deferWelcome: () => setPending(false),
    completeWelcome() {
      setPending(false);
      try {
        window.localStorage.setItem(WELCOME_KEY, "yes");
      } catch {
        // The visit can continue without browser storage.
      }
    },
  }));

  useEffect(() => {
    try {
      setPending(window.localStorage.getItem(WELCOME_KEY) !== "yes");
    } catch {
      setPending(true);
    }
  }, []);

  return <WelcomeActions.Provider value={actions}>
    <WelcomePending.Provider value={pending}>{children}</WelcomePending.Provider>
  </WelcomeActions.Provider>;
}

export function useWelcomePending() {
  return useContext(WelcomePending);
}

export function useWelcomeActions() {
  const actions = useContext(WelcomeActions);
  if (!actions) throw new Error("Missing welcome provider");
  return actions;
}
