"use client";

import { motion } from "motion/react";
import { useReducedMotionPreference } from "@/shared/lib/use-reduced-motion-preference";
import type { ReactNode } from "react";

export function Reveal({ children, className, order = 0 }: { children: ReactNode; className?: string; order?: number }) {
  const reduced = useReducedMotionPreference();

  return (
    <motion.div
      className={className}
      initial={reduced ? false : { opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduced ? { duration: 0 } : { duration: 0.37, delay: order * 0.057, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}
