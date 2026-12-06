export function displayName(locale: string, label: string, labelEn?: string | null): string {
  return locale === "en" ? labelEn ?? label : label;
}
