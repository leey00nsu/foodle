"use client";

import { motion } from "motion/react";
import type { ComponentProps } from "react";

import { useReducedMotionPreference } from "../lib/use-reduced-motion-preference";

import { Button } from "./button";

const PressButton = motion.create(Button);

export function MotionButton(props: ComponentProps<typeof PressButton>) {
  const reduced = useReducedMotionPreference();

  return (
    <PressButton
      whileTap={reduced || props.disabled ? undefined : { scale: 0.96, y: 3 }}
      transition={{ type: "spring", stiffness: 540, damping: 29 }}
      {...props}
    />
  );
}
