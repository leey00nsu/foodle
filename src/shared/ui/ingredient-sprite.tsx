"use client";

import Image from "next/image";
import { useState } from "react";

export function IngredientSprite({ url }: { url: string }) {
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

  return (
    <span className="foodle-ingredient-sprite" data-status={status} aria-hidden="true">
      {status !== "ready" && <span>?</span>}
      {status !== "failed" && (
        <Image src={url} alt="" width={64} height={64} unoptimized
          onLoad={() => setStatus("ready")} onError={() => setStatus("failed")} />
      )}
    </span>
  );
}
