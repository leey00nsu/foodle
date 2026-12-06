"use client";

import { Menu } from "@base-ui/react/menu";
import { hasLocale, useLocale, useTranslations } from "next-intl";
import { useContext, useRef } from "react";
import { Check, Globe } from "reicon-react";

import { useLocaleNavigation } from "@/shared/i18n/locale-navigation";
import { routing, type PublicLocale } from "@/shared/i18n/routing";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { PopupContainerContext } from "@/shared/ui/popup-scope";

import { foodleMenuItemClassName, foodleMenuPopupClassName } from "./menu-styles";

const languageNames = { ko: "한국어", en: "English" } satisfies Record<PublicLocale, string>;

export function LocaleMenu() {
  const locale = useLocale();
  const activeLocale = hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
  const t = useTranslations("Navigation");
  const { switchLocale } = useLocaleNavigation();
  const container = useContext(PopupContainerContext);
  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <Menu.Root modal={false}>
      <Menu.Trigger ref={trigger} aria-label={t("changeLanguage", { language: languageNames[activeLocale] })} render={<FoodleButton appearance="icon" />}>
        <Globe weight="Filled" aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal container={container ?? undefined}>
        <Menu.Positioner className="z-20" sideOffset={8} align="start">
          <Menu.Popup finalFocus={trigger} aria-label={t("language")} className={foodleMenuPopupClassName}>
            <Menu.RadioGroup value={activeLocale} onValueChange={switchLocale}>
              {routing.locales.map((option) => (
                <Menu.RadioItem key={option} value={option} lang={option} closeOnClick className={foodleMenuItemClassName}>
                  <span className="grid size-[1.15rem] place-items-center" aria-hidden="true">
                    <Menu.RadioItemIndicator><Check className="size-[1.15rem]" weight="Filled" /></Menu.RadioItemIndicator>
                  </span>
                  {languageNames[option]}
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
