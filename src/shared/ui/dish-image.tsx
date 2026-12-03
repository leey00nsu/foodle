"use client";

import { GallerySlash } from "reicon-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import { cn } from "../lib/utils";
import { Skeleton } from "./skeleton";

type DishPhotoProps = { src?: string | null; alt: string; priority?: boolean };
type DishImageProps = (DishPhotoProps | { placeholder: "loading" | "locked" }) & {
  className?: string;
  emptyClassName?: string;
};

const skeletonDelayMs = 150;
const dishLoadingClassName = "foodle-dish-loading pointer-events-none absolute inset-0 size-full rounded-[inherit] bg-[#e9c6ae]";

function DishPhoto({ src, alt, priority, emptyClassName }: DishPhotoProps & { emptyClassName?: string }) {
  const imageRef = useRef<HTMLImageElement>(null);
  const [status, setStatus] = useState<"pending" | "waiting" | "loaded" | "error">("pending");

  useEffect(() => {
    const image = imageRef.current;
    if (status !== "pending" || !image) return;

    const updatePending = () => {
      const next = !image.complete ? "waiting" : image.naturalWidth > 0 ? "loaded" : "error";
      setStatus((current) => current === "pending" ? next : current);
    };
    if (image.complete) {
      updatePending();
      return;
    }
    const timer = setTimeout(updatePending, skeletonDelayMs);
    return () => clearTimeout(timer);
  }, [status]);

  if (!src || status === "error") {
    return (
      <span className={cn("foodle-image-empty absolute inset-0 grid place-content-center justify-items-center gap-[.3rem] p-[.4rem] text-center text-[.76rem] text-[#735044]", emptyClassName)}>
        <GallerySlash weight="Filled" size={20} aria-hidden="true" />
        {src ? "이미지를 불러오지 못했어요" : "저장된 이미지가 없어요"}
      </span>
    );
  }

  return (
    <>
      {status === "waiting" && <Skeleton as="span" className={dishLoadingClassName} aria-hidden="true" />}
      <Image
        ref={imageRef}
        src={src}
        alt={alt}
        className="object-contain object-center"
        fill
        unoptimized
        loading={priority ? "eager" : "lazy"}
        sizes={priority ? "(max-width: 760px) 100vw, 540px" : "240px"}
        onLoad={({ currentTarget }) => setStatus(currentTarget.naturalWidth > 0 ? "loaded" : "error")}
        onError={() => setStatus("error")}
      />
    </>
  );
}

export function DishImage({ className, emptyClassName, ...props }: DishImageProps) {
  return (
    <span className={cn("foodle-dish-frame relative block aspect-square w-full min-w-0 overflow-hidden rounded-[.56rem] bg-[#f0d9c3]", className)}>
      {"placeholder" in props ? (
        props.placeholder === "loading" ? (
          <Skeleton as="span" className={dishLoadingClassName} aria-hidden="true" />
        ) : (
          <span
            className="foodle-dish-cover absolute inset-0 grid place-items-center bg-[#f0d9c3] font-brand text-[clamp(3.5rem,13vw,6rem)]/none font-extrabold text-[#633425]"
            aria-hidden="true"
          >?</span>
        )
      ) : (
        <DishPhoto key={props.src ?? undefined} emptyClassName={emptyClassName} {...props} />
      )}
    </span>
  );
}
