"use client";

import * as React from "react";
import { useMotionLoop } from "./leement-motion";

import { cn } from "../lib/utils";

type SkeletonProps = React.ComponentPropsWithoutRef<"div"> & {
  as?: "div" | "span";
  ref?: React.Ref<HTMLElement>;
  variant?: "neutral" | "brand";
  paused?: boolean;
};

function Skeleton({
  as: Element = "div",
  className,
  variant = "neutral",
  paused = false,
  ref: forwardedRef,
  ...props
}: SkeletonProps) {
  const ref = React.useRef<HTMLElement>(null);
  const setElement = React.useCallback((element: HTMLElement | null) => {
    ref.current = element;
  }, []);
  React.useImperativeHandle(forwardedRef, () => ref.current!);
  const { active } = useMotionLoop(
    ref,
    variant === "brand"
      ? { backgroundPosition: ["0% 50%", "100% 50%"] }
      : { opacity: [1, 0.5, 1] },
    variant === "brand" ? "cycle-brand-surface" : "cycle-pulse",
    paused,
    undefined,
    variant === "brand",
  );
  return (
    <Element
      ref={setElement}
      data-motion-paused={paused || !active}
      data-slot="skeleton"
      data-variant={variant}
      className={cn(
        "rounded-md",
        variant === "brand" ? "lm-brand-skeleton" : "bg-muted",
        className,
      )}
      {...props}
    />
  );
}

export type { SkeletonProps };
export { Skeleton };
