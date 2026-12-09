export const foodleShellClassName = [
  "foodle-shell min-h-dvh supports-[height:100svh]:min-h-svh",
  "py-[clamp(.75rem,2.4vw,2rem)] [@media(max-width:520px)]:py-[.4rem]",
  "bg-[radial-gradient(ellipse_at_50%_10%,#fff1df,#fffaf4_70%)]",
].join(" ");

export const foodlePageClassName = [
  "foodle-page mx-auto w-[min(100%-2rem,52rem)] overflow-clip rounded-[1.3rem] border border-[#ecd3ba] bg-[#fff6eb]",
  "[box-shadow:0_1rem_4rem_#7d3c1820,0_.3rem_1rem_#82431710]",
  "[@media(max-width:520px)]:w-[calc(100%-.7rem)] [@media(max-width:520px)]:rounded-[.92rem]",
].join(" ");

export const foodleLoadingRegionClassName = "foodle-loading-region grid min-h-20 place-items-center";

export const foodleHeaderSurfaceClassName = [
  "foodle-header min-h-[3.55rem] items-center gap-[.45rem]",
  "[border-bottom:1px_solid_#efd9c5] bg-[#ffefe1] px-[.95rem] py-[.34rem] [box-shadow:0_2px_.4rem_#5c30190d]",
  "[@media(max-width:520px)]:min-h-12 [@media(max-width:520px)]:px-[.4rem] [@media(max-width:520px)]:py-[.33rem]",
].join(" ");

export const foodleHeaderClassName = `${foodleHeaderSurfaceClassName} grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] [@media(max-width:600px)]:grid-cols-[auto_minmax(0,1fr)]`;

const foodleHeaderGroupClassName = "row-start-1 flex min-w-0 items-center gap-[.38rem] [@media(max-width:520px)]:gap-1";

export const foodleHeaderLogoClassName = `foodle-header-logo col-start-1 justify-self-start ${foodleHeaderGroupClassName}`;
export const foodleHeaderControlsClassName = `foodle-header-meta col-start-3 justify-self-end [@media(max-width:600px)]:col-start-2 ${foodleHeaderGroupClassName}`;
export const foodleHeaderLogoImageClassName = "h-[2.58rem] w-auto flex-none [@media(max-width:520px)]:h-[2.05rem]";

export const foodlePageTitlePillClassName = [
  "foodle-page-title flex min-w-0 items-center justify-center gap-[.42em] whitespace-nowrap",
  "rounded-[999px] border border-[#67372a] px-[clamp(.7rem,2vw,1.55rem)] py-[.42rem]",
  "bg-[linear-gradient(#874e3e,#642f24)] [box-shadow:inset_0_1px_#ffffff52,0_2px_4px_#67372a29]",
  "font-brand text-[clamp(1rem,2.35vw,1.34rem)]/[1.2] font-extrabold text-[#fff9ee] [&>svg]:size-[1.25em] [&>svg]:flex-none",
].join(" ");

export const foodlePageTitleClassName = [
  foodlePageTitlePillClassName,
  "col-start-2 row-start-1 justify-self-center",
  "[@media(max-width:600px)]:col-span-full [@media(max-width:600px)]:row-start-2 [@media(max-width:600px)]:mt-[.12rem] [@media(max-width:600px)]:mb-[.18rem]",
].join(" ");

export const journalPageClassName = "bg-transparent bg-[radial-gradient(ellipse_at_10%_12%,#fffaf1,#fff1e2_75%)]";
export const journalTitleClassName = `${foodlePageTitleClassName} [&:focus:not(:focus-visible)]:outline-none`;
export const journalBodyClassName = "grid gap-[.9rem] p-[clamp(.75rem,2.6vw,1.3rem)]";
export const journalCardClassName = "gap-0 rounded-[1.15rem] border-[#eed8c2] bg-(--foodle-cream) p-[clamp(.58rem,1.8vw,1rem)] text-(--lm-color-foreground-default) [box-shadow:inset_0_1px_white,0_.18rem_.28rem_#8e49241b]";

export const archiveRetryClassName = "mt-[.35rem] grid justify-items-center gap-[.45rem] text-center [&>p]:text-[.85rem] [&>p]:text-[#734a36]";
export const leaderboardPanelClassName = "min-w-0 rounded-[1.1rem] border p-[clamp(.72rem,2.2vw,1.1rem)] [box-shadow:inset_0_0_0_2px_#fff8ea,0_.21rem_.45rem_#8d49161a]";
export const leaderboardHeadingClassName = "m-0 flex items-center gap-[.35em] font-brand text-[clamp(1rem,3.25vw,1.36rem)]/[1.25] font-[750] text-[#572c22] [&>svg]:size-[1.25em] [&>svg]:flex-none";
export const leaderboardMessageClassName = "m-0 mt-[.44rem] text-[.89rem] text-[#6c4335]";

export const foodleResultPanelClassName = "rounded-2xl border border-[#ecd2ba] bg-[#fffaf2] p-[clamp(.65rem,2vw,.95rem)] [box-shadow:inset_0_0_0_2px_#fffdf8,0_.21rem_.45rem_#8d49161a]";
