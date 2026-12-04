export const ADMIN_LOGIN_PATH = "/admin/login";
export const ADMIN_HOME_PATH = "/admin/puzzles";
export const ADMIN_INGREDIENTS_PATH = "/admin/ingredients";
export const ADMIN_RETURN_TO_HEADER = "x-foodle-admin-return-to";

export function adminReturnTo(value: unknown): string {
  if (typeof value !== "string" || value.length > 2048 || /[\\\u0000-\u0020\u007f]/.test(value)) {
    return ADMIN_HOME_PATH;
  }

  const pathname = value.split(/[?#]/, 1)[0];
  if (
    !/^\/admin(?:\/[a-z0-9][a-z0-9_-]*)+\/?$/i.test(pathname) ||
    !pathname.startsWith("/admin/") ||
    pathname.toLowerCase() === ADMIN_LOGIN_PATH ||
    pathname.toLowerCase().startsWith(`${ADMIN_LOGIN_PATH}/`)
  ) {
    return ADMIN_HOME_PATH;
  }

  const url = new URL(value, "https://foodle.invalid");
  return url.pathname + url.search + url.hash;
}

export function adminLoginUrl(returnTo: unknown, error?: string): string {
  const search = new URLSearchParams();
  const path = adminReturnTo(returnTo);
  if (path !== ADMIN_HOME_PATH) search.set("next", path);
  if (error) search.set("error", error);
  return search.size ? `${ADMIN_LOGIN_PATH}?${search}` : ADMIN_LOGIN_PATH;
}
