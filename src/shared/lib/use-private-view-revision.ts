"use client";

import { useEffect, useId, useState } from "react";

export function usePrivateViewRevision() {
  const id = useId();
  const [revision, setRevision] = useState(0);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    let hidden = document.visibilityState === "hidden";
    setVisible(!hidden);

    function hide() {
      hidden = true;
      setVisible(false);
    }
    function show() {
      if (!hidden) return;
      hidden = false;
      setRevision((current) => current + 1);
      setVisible(true);
    }
    function visibilityChanged() {
      if (document.visibilityState === "hidden") hide();
      else show();
    }
    function pageShown(event: PageTransitionEvent) {
      if (event.persisted) show();
    }
    document.addEventListener("visibilitychange", visibilityChanged);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", pageShown);
    return () => {
      document.removeEventListener("visibilitychange", visibilityChanged);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", pageShown);
    };
  }, []);

  return { revision: id + ":" + revision, visible };
}
