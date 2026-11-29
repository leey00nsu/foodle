"use client";

import { GallerySlash } from "reicon-react";
import Image from "next/image";
import { useState } from "react";

export function DishImage({ src, alt, priority }: { src?: string | null; alt: string; priority?: boolean }) {
  const [broken, setBroken] = useState(false);

  return (
    <span className="foodle-dish-frame">
      {src && !broken ? (
        <Image
          src={src}
          alt={alt}
          fill
          unoptimized
          loading={priority ? "eager" : "lazy"}
          sizes={priority ? "(max-width: 760px) 100vw, 540px" : "240px"}
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="foodle-image-empty">
          <GallerySlash weight="Filled" size={20} aria-hidden="true" />
          {broken ? "이미지를 불러오지 못했어요" : "저장된 이미지가 없어요"}
        </span>
      )}
    </span>
  );
}
