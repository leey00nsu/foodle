import type { ReactNode } from "react";

export function AdminPageHeader({ title, icon, actions }: {
  title: string;
  icon: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="flex min-w-0 items-center gap-2 font-brand text-xl/[1.2] font-extrabold sm:text-2xl/[1.2] [&>svg]:size-[1.15em] [&>svg]:shrink-0">
        {icon}{title}
      </h1>
      {actions && <div className="flex min-w-0 flex-wrap items-start gap-2">{actions}</div>}
    </header>
  );
}
