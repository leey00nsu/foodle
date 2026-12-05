type JsonRequestOptions = RequestInit & { timeoutMs?: number };

export class JsonHttpError extends Error {
  readonly code?: string;
  readonly reloadToday: boolean;

  constructor(readonly status: number, readonly headers: Headers, body: unknown) {
    super(`HTTP ${status}`);
    this.name = "JsonHttpError";
    const detail = body && typeof body === "object" && "error" in body ? body.error : undefined;
    if (detail && typeof detail === "object" && "code" in detail && typeof detail.code === "string") {
      this.code = detail.code;
    }
    this.reloadToday = !!(detail && typeof detail === "object" && "reloadToday" in detail && detail.reloadToday === true);
  }
}

export async function requestJson<T>(
  path: string,
  { signal, timeoutMs, ...options }: JsonRequestOptions = {},
): Promise<{ data: T; status: number; headers: Headers }> {
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  if (signal?.aborted) cancel();
  else signal?.addEventListener("abort", cancel, { once: true });
  const timer = timeoutMs === undefined ? undefined : setTimeout(() => {
    controller.abort(new DOMException("The request timed out.", "TimeoutError"));
  }, timeoutMs);

  try {
    controller.signal.throwIfAborted();
    const response = await fetch(path, { cache: "no-store", ...options, signal: controller.signal });
    const data = await response.json().catch((error: unknown) => {
      if (response.ok) throw error;
      return undefined;
    });
    controller.signal.throwIfAborted();
    if (!response.ok) throw new JsonHttpError(response.status, response.headers, data);
    return { data, status: response.status, headers: response.headers };
  } catch (error) {
    controller.signal.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

export function postJson<T>(path: string, body: object, options?: Omit<JsonRequestOptions, "method" | "body">) {
  const headers = new Headers(options?.headers);
  headers.set("Content-Type", "application/json");
  return requestJson<T>(path, { ...options, method: "POST", headers, body: JSON.stringify(body) });
}
