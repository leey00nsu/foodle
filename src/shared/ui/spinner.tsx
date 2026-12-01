"use client";

import { useRef } from "react";

import { cn } from "../lib/utils";
import { useMotionLoop } from "./leement-motion";

export function Spinner({ label, size = "md" }: {
  label?: string;
  size?: "md" | "lg";
}) {
  const ring = useRef<HTMLSpanElement>(null);
  useMotionLoop(ring, { rotate: [0, 360] }, "cycle-spin");

  return (
    <span
      data-slot="spinner"
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("inline-flex shrink-0 items-center", size === "lg" ? "size-8" : "size-5")}
    >
      <span
        ref={ring}
        aria-hidden="true"
        className="block size-full rounded-full border-2 border-current/25 border-t-current"
      />
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}
