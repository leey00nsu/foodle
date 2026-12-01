"use client";

import { cva } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "../lib/utils";
import { MotionButton } from "./motion-button";

type Appearance = "gold" | "cocoa" | "cream" | "text" | "icon" | "brand" | "history" | "filter" | "day";

const buttonStyles = cva([
  "foodle-button inline-flex min-h-12 min-w-0 max-w-full shrink-0 items-center justify-center gap-[.46rem] px-[.85rem] py-[.55rem]",
  "rounded-[999px] border border-(--foodle-button-edge) font-brand text-sm/[1.25] font-extrabold text-(--foodle-button-ink)",
  "h-auto text-center wrap-anywhere whitespace-normal no-underline",
  "[--foodle-button-surface:#fffaf2] [--foodle-button-hover:#f8e6d2] [--foodle-button-edge:#e5c6ae]",
  "[--foodle-button-ink:#67372a] [--foodle-button-shadow:0_2px_2px_#71401b19]",
  "[background:var(--foodle-button-surface)] [box-shadow:var(--foodle-button-shadow)]",
  "[&_svg]:pointer-events-none [&_svg]:size-5 [&_svg]:flex-none [&>[data-slot=spinner]]:size-5 [&>[data-slot=spinner]]:flex-none",
  "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-(--lm-color-focus-ring)",
  "disabled:pointer-events-none disabled:opacity-[.56] aria-disabled:opacity-[.56] aria-busy:cursor-wait",
  "hover:[&:not(:disabled,[aria-disabled=true])]:[background:var(--foodle-button-hover)]",
], {
  variants: {
    size: {
      default: null,
      large: "min-h-[var(--foodle-button-large-height,3.45rem)] px-[1.2rem] py-[.6rem] text-[1.07rem]/[1.25] [@media(max-width:520px)]:min-h-[var(--foodle-button-large-height,3.1rem)]",
    },
    appearance: {
      gold: [
        "border-2 [--foodle-button-edge:#fffaf0] [--foodle-button-ink:#4c2c1b]",
        "[--foodle-button-surface:linear-gradient(#ffe787,#ffc538_74%,#ef9e21)]",
        "[--foodle-button-hover:linear-gradient(#fff2a9,#ffd254_74%,#ee9d24)]",
        "[--foodle-button-shadow:inset_0_2px_#fff7c2,0_2px_#a75c1d,0_3px_5px_#a75c1d30]",
      ],
      cocoa: [
        "[--foodle-button-edge:#4d2116] [--foodle-button-ink:#fff9ef]",
        "[--foodle-button-surface:linear-gradient(#774233,#573022_80%)]",
        "[--foodle-button-hover:linear-gradient(#8e503c,#603226_78%)]",
        "[--foodle-button-shadow:inset_0_1px_#ffffff35,0_2px_#3d2316]",
      ],
      cream: "[&_svg]:size-[1.35rem]",
      text: [
        "min-h-11 px-[.54rem] py-[.3rem] [--foodle-button-surface:transparent] [--foodle-button-edge:transparent] [--foodle-button-shadow:none]",
        "hover:[&:not(:disabled,[aria-disabled=true])]:underline hover:[&:not(:disabled,[aria-disabled=true])]:underline-offset-[.2em]",
      ],
      brand: "min-h-11 rounded-[.7rem] px-[.13rem] py-0 [--foodle-button-surface:transparent] [--foodle-button-edge:transparent] [--foodle-button-shadow:none]",
      icon: "min-h-11 w-11 px-0 py-0 aria-expanded:[background:var(--foodle-button-hover)]",
      filter: "min-h-11 aria-pressed:[--foodle-button-surface:#ffe0b8] aria-pressed:[--foodle-button-hover:#ffd897] aria-pressed:[--foodle-button-edge:#a25834]",
      history: "w-full justify-start rounded-[.65rem] px-2 py-[.3rem] [--foodle-button-surface:#fffdf7] [--foodle-button-edge:#ead6c3] [--foodle-button-shadow:none]",
      day: [
        "min-h-10 w-full gap-[.1rem] rounded-[.55rem] px-0 py-[.16rem]",
        "[--foodle-button-surface:#ffeecc] [--foodle-button-hover:#ffdfa2] [--foodle-button-shadow:inset_0_1px_#fff9ef]",
        "data-[outcome=failure]:[--foodle-button-hover:#f5c9bf]",
      ],
    },
  },
});

type FoodleButtonProps = Omit<ComponentProps<typeof MotionButton>, "size" | "variant" | "className" | "unstyled"> & {
  appearance: Appearance;
  className?: string;
  size?: "default" | "large";
};

export function FoodleButton({ appearance, size = "default", className, ...props }: FoodleButtonProps) {
  return (
    <MotionButton
      {...props}
      unstyled
      variant="ghost"
      size={appearance === "icon" ? "icon" : "default"}
      data-appearance={appearance}
      data-foodle-size={size}
      className={cn(buttonStyles({ appearance, size }), className)}
    />
  );
}
