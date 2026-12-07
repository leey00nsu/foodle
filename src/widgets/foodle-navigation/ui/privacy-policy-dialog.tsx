"use client";

import { useTranslations } from "next-intl";
import { useRef, type ReactNode } from "react";
import { InfoCircle, X } from "reicon-react";

import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/shared/ui/dialog";
import { PLAYER_SESSION_MAX_AGE_DAYS } from "@/entities/puzzle/model/play-scope";
import { FoodleButton } from "@/shared/ui/foodle-button";

const email = "code.orangutan.business@gmail.com";

export function PrivacyPolicyDialog() {
  const nav = useTranslations("Navigation");
  const common = useTranslations("Common");
  const t = useTranslations("Privacy");
  const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;
  const code = (chunks: ReactNode) => <code>{chunks}</code>;
  const body = useRef<HTMLDivElement>(null);

  return (
    <Dialog>
      <DialogTrigger render={<FoodleButton appearance="icon" aria-label={nav("privacy")} />}>
        <InfoCircle weight="Filled" aria-hidden="true" />
      </DialogTrigger>
      <DialogContent
        variant="foodle"
        className="w-[min(calc(100%-1.35rem),40rem)] max-w-none grid-rows-[auto_minmax(0,1fr)] overflow-hidden"
        showCloseButton={false}
        initialFocus={body}
      >
        <div className="flex items-center justify-between gap-3 border-b border-(--foodle-line) pb-2">
          <DialogTitle variant="foodle" className="mb-0">{nav("privacy")}</DialogTitle>
          <DialogClose render={<FoodleButton appearance="icon" aria-label={common("close")} />}>
            <X weight="Filled" aria-hidden="true" />
          </DialogClose>
        </div>
        <div
          ref={body}
          role="region"
          aria-label={t("body")}
          tabIndex={0}
          className="grid min-w-0 content-start gap-4 overflow-y-auto overscroll-contain rounded-md px-1 pb-1 text-base leading-relaxed wrap-anywhere [scrollbar-gutter:stable] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--lm-color-focus-ring) [&_h3]:mb-1 [&_h3]:font-bold [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:ps-5"
        >
          <p>{t.rich("intro", { strong })}</p>

          <section>
            <h3>{t("collectionTitle")}</h3>
            <p>{t("collectionIntro")}</p>
            <ul>
              <li>{t.rich("localStorage", { strong, code })}</li>
              <li>{t.rich("play", { strong })}</li>
              <li>{t.rich("rankings", { strong })}</li>
              <li>{t.rich("feedback", { strong })}</li>
              <li>{t.rich("automatic", { strong })}</li>
              <li>{t.rich("rateLimiting", { strong })}</li>
              <li>{t.rich("emailCollection", { strong })}</li>
            </ul>
          </section>

          <section>
            <h3>{t("purposesTitle")}</h3>
            <ul>
              <li>{t("servicePurpose")}</li>
              <li>{t("securityPurpose")}</li>
              <li>{t("feedbackPurpose")}</li>
              <li>{t("contactPurpose")}</li>
            </ul>
          </section>

          <section>
            <h3>{t("retentionTitle")}</h3>
            <ul>
              <li>{t.rich("browserRetention", { strong, days: PLAYER_SESSION_MAX_AGE_DAYS })}</li>
              <li>{t.rich("serverRetention", { strong })}</li>
              <li>{t.rich("feedbackRetention", { strong })}</li>
              <li>{t.rich("rateRetention", { strong, hours: 24 })}</li>
              <li>{t.rich("emailRetention", { strong })}</li>
              <li>{t.rich("deletionMethod", { strong })}</li>
            </ul>
          </section>

          <section>
            <h3>{t.rich("browserTitle", { code })}</h3>
            <p>{t("browserControls")}</p>
            <ul>
              <li>{t("chrome")}</li>
            </ul>
          </section>

          <section>
            <h3>{t("infrastructureTitle")}</h3>
            <ul>
              <li>{t.rich("cloudflare", { strong })}</li>
              <li>{t.rich("gmail", { strong })}</li>
            </ul>
          </section>

          <section>
            <h3>{t("contactTitle")}</h3>
            <p>{t("rights")}</p>
            <ul>
              <li>{t.rich("operator", { strong, name: "code.orangutan" })}</li>
              <li>{t.rich("email", { strong, email, link: (chunks) => <a className="rounded-sm font-semibold text-[#953e29] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--lm-color-focus-ring)" href={`mailto:${email}`}>{chunks}</a> })}</li>
            </ul>
          </section>

          <p>{t.rich("effectiveDate", { strong })}</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
