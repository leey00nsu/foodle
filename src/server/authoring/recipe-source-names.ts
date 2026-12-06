import type { DishNames } from "@/entities/puzzle/model/menu-calendar";

export function normalizedMenuName(name: string) {
  return name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
}

const unstorableNameCharacter = /[\x00\uD800-\uDFFF]/u;

export function isKoreanMenuName(name: string) {
  return !unstorableNameCharacter.test(name) && /\p{Script=Hangul}/u.test(name.normalize("NFKC"));
}

export function isEnglishMenuName(name: string) {
  const letters = name.normalize("NFKC").match(/\p{L}/gu);
  return !unstorableNameCharacter.test(name) && letters !== null && letters.every((character) => /\p{Script=Latin}/u.test(character));
}

export function sourceNames({ menuName, menuNameEn }: DishNames) {
  return [menuName, menuNameEn];
}
