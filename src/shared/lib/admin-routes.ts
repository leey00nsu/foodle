export const ADMIN_ROOT_PATH = "/admin";
export const ADMIN_LOGIN_PATH = `${ADMIN_ROOT_PATH}/login`;
export const ADMIN_HOME_PATH = `${ADMIN_ROOT_PATH}/puzzles`;
export const ADMIN_INGREDIENTS_PATH = `${ADMIN_ROOT_PATH}/ingredients`;
export const ADMIN_FEEDBACK_PATH = `${ADMIN_ROOT_PATH}/feedback`;
export const ADMIN_LOGIN_API_PATH = "/api/admin/login";
export const ADMIN_LOGOUT_API_PATH = "/api/admin/logout";
export const ADMIN_MENU_PLANNING_API_PATH = "/api/admin/menu-planning";
export const ADMIN_PUZZLE_REVIEW_API_PATH = "/api/admin/puzzle-review";
export const ADMIN_RETURN_TO_HEADER = "x-foodle-admin-return-to";

const MAX_ADMIN_RETURN_TO_LENGTH = 2048;
const ADMIN_RETURN_TO_BASE = "https://foodle.invalid";

export function adminCalendarPath(month: string, date?: string): string {
  const path = date === undefined ? ADMIN_HOME_PATH : `${ADMIN_HOME_PATH}/${date}`;
  return `${path}?${new URLSearchParams({ month })}`;
}

export function adminReturnTo(value: unknown): string {
  if (typeof value !== "string" || value.length > MAX_ADMIN_RETURN_TO_LENGTH || /[\\\u0000-\u0020\u007f]/.test(value)) {
    return ADMIN_HOME_PATH;
  }

  const pathname = value.split(/[?#]/, 1)[0];
  if (
    !/^\/admin(?:\/[a-z0-9][a-z0-9_-]*)+\/?$/i.test(pathname) ||
    !pathname.startsWith(`${ADMIN_ROOT_PATH}/`) ||
    pathname.toLowerCase() === ADMIN_LOGIN_PATH ||
    pathname.toLowerCase().startsWith(`${ADMIN_LOGIN_PATH}/`)
  ) {
    return ADMIN_HOME_PATH;
  }

  const url = new URL(value, ADMIN_RETURN_TO_BASE);
  return url.pathname + url.search + url.hash;
}

export function adminLoginUrl(returnTo: unknown, error?: string): string {
  const search = new URLSearchParams();
  const path = adminReturnTo(returnTo);
  if (path !== ADMIN_HOME_PATH) search.set("next", path);
  if (error) search.set("error", error);
  return search.size ? `${ADMIN_LOGIN_PATH}?${search}` : ADMIN_LOGIN_PATH;
}
