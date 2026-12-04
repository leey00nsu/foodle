"use client";

import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  useReactTable,
  type FilterFn,
} from "@tanstack/react-table";
import { Fragment, useMemo, useState } from "react";
import { Search } from "reicon-react/icons/Search";

import { adminFieldClassName, adminLabelClassName } from "@/features/admin-shell/admin-styles";
import type { staticIngredientCatalog } from "@/server/authoring/static-ingredient-catalog";
import { cn } from "@/shared/lib/utils";
import { Card } from "@/shared/ui/card";
import { journalCardClassName } from "@/shared/ui/foodle-layout";
import { IngredientSprite } from "@/shared/ui/ingredient-sprite";

type Ingredient = (typeof staticIngredientCatalog)[number];

const column = createColumnHelper<Ingredient>();
const columns = [
  column.accessor("id", {
    enableGlobalFilter: false,
    header: () => <th scope="col" className="w-10 px-1 py-2 text-center sm:w-14">번호</th>,
    cell: ({ getValue }) => <td className="px-1 py-1.5 text-center tabular-nums">{getValue()}</td>,
  }),
  column.accessor("iconUrl", {
    enableGlobalFilter: false,
    header: () => <th scope="col" className="w-[3.65rem] px-2 py-2 text-center sm:w-20">아이콘</th>,
    cell: ({ getValue }) => (
      <td className="px-2 py-1.5">
        <IngredientSprite url={getValue()} className="mx-auto size-11 rounded-[.55rem] bg-(--lm-color-surface-muted)" />
      </td>
    ),
  }),
  column.accessor(({ label, nameEn }) => [label, nameEn] as const, {
    id: "name",
    header: () => <th scope="col" className="w-[38%] px-2 py-2 sm:w-[44%]">식재료명</th>,
    cell: ({ getValue }) => {
      const [label, nameEn] = getValue();
      return (
        <th scope="row" className="px-2 py-1.5 text-left font-normal wrap-anywhere">
          <span className="block font-brand font-extrabold">{label}</span>
          <span lang="en" className="block text-xs text-muted-foreground sm:text-sm">{nameEn}</span>
        </th>
      );
    },
  }),
  column.accessor("key", {
    header: () => <th scope="col" className="px-2 py-2">공식 키</th>,
    cell: ({ getValue }) => (
      <td className="px-2 py-1.5 wrap-anywhere">
        <code className="text-xs sm:text-sm">{getValue()}</code>
      </td>
    ),
  }),
];

function normalizeSearch(search: string) {
  return search.normalize("NFKC").trim().toLowerCase();
}

const ingredientFilter: FilterFn<Ingredient> = (row, columnId, query: string) => {
  const value = row.getValue<string | readonly string[]>(columnId);
  const terms = typeof value === "string" ? [value] : value;
  return terms.some((term) => term.normalize("NFKC").toLowerCase().includes(query));
};
ingredientFilter.resolveFilterValue = normalizeSearch;

export function IngredientCatalog({ ingredients }: { ingredients: typeof staticIngredientCatalog }) {
  const [search, setSearch] = useState("");
  const data = useMemo(() => [...ingredients], [ingredients]);
  const table = useReactTable({
    data,
    columns,
    state: { globalFilter: search },
    onGlobalFilterChange: setSearch,
    globalFilterFn: ingredientFilter,
    // The default only allows string and number values, while the name column stores both names.
    getColumnCanGlobalFilter: () => true,
    getRowId: ({ key }) => key,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });
  const query = normalizeSearch(search);
  const rows = table.getRowModel().rows;

  return (
    <>
      <Card className={cn(journalCardClassName, "gap-3 sm:flex-row sm:items-end sm:justify-between")}>
        <div className="grid w-full min-w-0 gap-2 sm:max-w-md">
          <label htmlFor="ingredient-search" className={adminLabelClassName}>재료 검색</label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground" weight="Filled" aria-hidden="true" />
            <input
              id="ingredient-search"
              type="search"
              value={search}
              onChange={(event) => table.setGlobalFilter(event.target.value)}
              placeholder="공식 키, 한글명 또는 영문명"
              className={cn(adminFieldClassName, "pl-10")}
            />
          </div>
        </div>
        <p role="status" className={cn(adminLabelClassName, "justify-self-start self-start rounded-[.65rem] border border-(--foodle-line) bg-(--lm-color-action-secondary) px-3 py-2 sm:shrink-0 sm:self-end")}>
          {query ? `검색 결과 ${rows.length}개 / 전체 ${ingredients.length}개` : `전체 ${ingredients.length}개`}
        </p>
      </Card>
      {rows.length ? (
        <Card className={cn(journalCardClassName, "p-0")}>
          <table aria-label="공식 식재료" className="w-full table-fixed border-collapse text-left">
            <thead className="border-b border-(--foodle-line) bg-(--lm-color-background-subtle) font-brand">
              {table.getHeaderGroups().map((group) => (
                <tr key={group.id}>
                  {group.headers.map((header) => (
                    <Fragment key={header.id}>
                      {flexRender(header.column.columnDef.header, header.getContext())}
                    </Fragment>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-(--foodle-line)">
              {rows.map((row) => (
                <tr key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <Fragment key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </Fragment>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : (
        <Card className={journalCardClassName}>
          <p>검색어와 일치하는 재료가 없습니다.</p>
        </Card>
      )}
    </>
  );
}
