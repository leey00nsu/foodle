import { BookOpen } from "reicon-react/icons/BookOpen";

import { IngredientCatalog } from "@/features/admin-ingredients/ingredient-catalog";
import { AdminPageHeader } from "@/features/admin-shell/admin-page-header";
import { requireAdminPageSession } from "@/server/admin/page-auth";
import { getActiveIngredientCatalogVersion, staticIngredientCatalogForVersion } from "@/server/authoring/static-ingredient-catalog";

export const metadata = { title: "재료 조회" };

export default async function AdminIngredientsPage() {
  await requireAdminPageSession();
  const ingredients = staticIngredientCatalogForVersion(getActiveIngredientCatalogVersion());

  return (
    <>
      <AdminPageHeader title="재료 조회" icon={<BookOpen weight="Filled" aria-hidden="true" />} />
      <IngredientCatalog ingredients={ingredients} />
    </>
  );
}
