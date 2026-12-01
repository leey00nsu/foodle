export const resultRibbonClassName = [
  "relative table [--ribbon-tail:linear-gradient(#c54b31,#ee7b50)]",
  "[&::before,&::after]:absolute [&::before,&::after]:-bottom-[.26rem] [&::before,&::after]:h-[76%] [&::before,&::after]:w-[clamp(.9rem,4vw,2.4rem)]",
  "[&::before,&::after]:[background-image:var(--ribbon-tail)] [&::before,&::after]:[clip-path:polygon(0_0,100%_0,100%_100%,0_100%,18%_50%)]",
  "before:right-[97%] before:[transform:rotate(-12deg)] after:left-[97%] after:[transform:scaleX(-1)_rotate(-12deg)]",
].join(" ");

export const resultRibbonTitleClassName = [
  "relative z-1 m-0 inline-flex items-center justify-center gap-[.45rem] rounded-[.8em_.8em_.46em_.46em] border border-[#ffb28a] px-[1.05em] py-[.47em]",
  "bg-[linear-gradient(#ee7950,#b83b26)] [box-shadow:inset_0_2px_#ffe0ad7a,0_.25rem_.4rem_#8a3e2638]",
  "text-center font-brand text-[clamp(1.18rem,4.8vw,2.2rem)]/[1.15] font-bold whitespace-normal text-[#fff9ee] text-shadow-[0_2px_#8e3620]",
].join(" ");
