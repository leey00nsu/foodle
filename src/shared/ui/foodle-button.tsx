"use client";

import type { ComponentProps } from "react";

import { cn } from "../lib/utils";
import { MotionButton } from "./motion-button";

type Appearance = "gold" | "cocoa" | "cream" | "text" | "icon" | "brand" | "history" | "filter" | "day";

type FoodleButtonProps = Omit<ComponentProps<typeof MotionButton>, "size" | "variant" | "className"> & {
  appearance: Appearance;
  className?: string;
  size?: "default" | "large";
};

export function FoodleButton({ appearance, size = "default", className, ...props }: FoodleButtonProps) {
  return (
    <MotionButton
      {...props}
      variant="ghost"
      size={appearance === "icon" ? "icon" : "default"}
      data-appearance={appearance}
      data-foodle-size={size}
      className={cn("foodle-button", className)}
    />
  );
}
