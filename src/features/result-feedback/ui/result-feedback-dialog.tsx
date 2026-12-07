"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { ChatRoundLine, X } from "reicon-react";
import { useId, useRef } from "react";

import { RESULT_FEEDBACK_MAX_LENGTH } from "@/entities/puzzle/model/result-feedback";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/shared/ui/dialog";
import { FoodleButton } from "@/shared/ui/foodle-button";

import type { useResultFeedback } from "../model/use-result-feedback";

export function ResultFeedbackDialog({ feedback }: { feedback: ReturnType<typeof useResultFeedback> }) {
  const t = useTranslations("ResultFeedback");
  const common = useTranslations("Common");
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const fieldId = useId();
  const countId = useId();
  const privacyId = useId();
  const { message, status } = feedback;
  const sending = status === "sending";
  const error = status !== "idle" && status !== "sending" && status !== "received" ? status : null;

  return (
    <Dialog open={feedback.open} onOpenChange={feedback.setOpen}>
      <DialogTrigger ref={trigger} render={<FoodleButton appearance="cream" className="px-2" />}>
        <ChatRoundLine weight="Filled" aria-hidden="true" /> <span className="min-w-0 text-balance">{t("open")}</span>
      </DialogTrigger>
      <DialogContent
        variant="foodle"
        className="w-[min(calc(100%-1.35rem),30rem)] max-w-none overscroll-contain"
        showCloseButton={false}
        initialFocus={closeButton}
        finalFocus={trigger}
      >
        <DialogClose
          ref={closeButton}
          render={<FoodleButton appearance="icon" aria-label={common("close")} className="foodle-result-close" />}
        >
          <X weight="Filled" aria-hidden="true" />
        </DialogClose>
        <div className="flex min-w-0 items-center gap-2.5 pe-11">
          <Image className="h-auto w-[clamp(2.65rem,12vw,4.9rem)] shrink-0" src="/foodle-art/chef-retry.webp" alt="" width={420} height={455} />
          <div className="min-w-0">
            <DialogTitle variant="foodle" className="mb-1 text-[clamp(1.2rem,4.8vw,1.7rem)] wrap-anywhere">{t("open")}</DialogTitle>
            <DialogDescription className="text-[#644131]">{t("description")}</DialogDescription>
          </div>
        </div>
        <form className="grid min-w-0 gap-2.5" onSubmit={(event) => {
          event.preventDefault();
          void feedback.submit();
        }}>
          <div className="grid gap-1">
            <label htmlFor={fieldId} className="font-bold">{t("label")}</label>
            <div className="grid rounded-xl border border-[#ddbdab] bg-[#fffdf8] px-2.5 py-2 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-(--lm-color-focus-ring)">
              <textarea
                id={fieldId}
                className="min-h-20 w-full resize-y bg-transparent text-base outline-none placeholder:text-[#79584b]"
                value={message}
                placeholder={t("placeholder")}
                maxLength={RESULT_FEEDBACK_MAX_LENGTH}
                rows={3}
                required
                readOnly={sending}
                aria-describedby={`${countId} ${privacyId}`}
                aria-invalid={error === "INVALID_FEEDBACK" || undefined}
                onChange={(event) => feedback.changeMessage(event.target.value)}
              />
              <span id={countId} className="justify-self-end text-xs text-[#765145] tabular-nums">
                {t("count", { count: message.length, max: RESULT_FEEDBACK_MAX_LENGTH })}
              </span>
            </div>
            <p id={privacyId} className="text-xs text-[#765145]">{t("privacy")}</p>
          </div>
          {error && <p role="alert" className="rounded-lg bg-[#fbe3d9] p-2 font-bold text-[#8a3025]">{t(error)}</p>}
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
            <DialogClose render={<FoodleButton appearance="cream" />}>
              {status === "received" ? common("close") : t("cancel")}
            </DialogClose>
            <FoodleButton appearance="gold" type="submit" disabled={!feedback.canSubmit || sending} focusableWhenDisabled aria-busy={sending || undefined}>
              {sending ? t("sending") : error ? t("retry") : t("send")}
            </FoodleButton>
          </div>
        </form>
        <div role="status">
          {status === "received" && <p className="rounded-lg bg-[#eaf0d6] p-2 text-center font-bold text-[#3b552a]">{t("received")}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
