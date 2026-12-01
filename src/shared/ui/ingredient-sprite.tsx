"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "../lib/utils";

export function IngredientSprite({ url, className }: { url: string; className?: string }) {
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

  return (
    <span
      className={cn("foodle-ingredient-sprite relative grid size-12 flex-none place-items-center data-[status=loading]:[&_img]:opacity-0", className)}
      data-status={status}
      aria-hidden="true"
    >
      {status !== "ready" && (
        <span className="grid size-6 place-items-center rounded-[.35rem] border border-dashed border-(--foodle-line)">?</span>
      )}
      {status !== "failed" && (
        <Image src={url} alt="" width={64} height={64} unoptimized
          className="absolute inset-0 size-full object-contain [image-rendering:pixelated]"
          onLoad={() => setStatus("ready")} onError={() => setStatus("failed")} />
      )}
    </span>
  );
}
