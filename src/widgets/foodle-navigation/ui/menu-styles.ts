export const foodleMenuPopupClassName = "foodle-page-menu grid min-w-[10.5rem] gap-[.2rem] rounded-2xl border border-(--foodle-line) bg-(--foodle-cream) p-[.35rem] text-(--lm-color-foreground-default) [box-shadow:0_.45rem_1.25rem_#58281924]";

export const foodleMenuItemClassName = [
  "flex min-h-11 items-center gap-[.45rem] rounded-[.65rem] px-[.65rem] text-[.88rem] font-[760] [&>svg]:size-[1.15rem]",
  "aria-[current=page]:text-[#953e29] aria-checked:text-[#953e29]",
  "[&:is(:hover,[data-highlighted])]:bg-[#f8e6d2] [&:is(:hover,[data-highlighted])]:outline-2 [&:is(:hover,[data-highlighted])]:-outline-offset-2 [&:is(:hover,[data-highlighted])]:outline-(--lm-color-focus-ring)",
].join(" ");
