"use client";

import { useRef } from "react";
import { X } from "reicon-react/icons/X";

import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/shared/ui/dialog";
import { FoodleButton } from "@/shared/ui/foodle-button";

export function ConfirmAction({ open, onOpenChange, message, label = "확인", appearance = "gold", onConfirm, returnFocus }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  message: string;
  label?: string;
  appearance?: "gold" | "cocoa";
  onConfirm: () => void;
  returnFocus: React.RefObject<HTMLElement | null>;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent variant="foodle" showCloseButton={false} initialFocus={cancel} finalFocus={returnFocus}>
        <div className="flex items-center justify-between gap-3 border-b border-(--foodle-line) pb-2">
          <DialogTitle variant="foodle" className="mb-0">{label}</DialogTitle>
          <DialogClose render={<FoodleButton appearance="icon" aria-label="닫기" />}>
            <X weight="Filled" aria-hidden="true" />
          </DialogClose>
        </div>
        <DialogDescription className="text-base wrap-anywhere">{message}</DialogDescription>
        <DialogFooter>
          <DialogClose render={<FoodleButton ref={cancel} appearance="cream" />}>취소</DialogClose>
          <DialogClose render={<FoodleButton appearance={appearance} onClick={onConfirm} />}>{label}</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
