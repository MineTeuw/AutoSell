export class ApiClientError extends Error {
  status: number;
  code: string;
  retryAfter: number | null;
  details: unknown;

  constructor(status: number, code: string, message: string, retryAfter: number | null = null, details?: unknown) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
    this.details = details;
  }
}

export function parseRetryAfterHeader(value: string | null | undefined): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, Math.ceil((date - Date.now()) / 1000));
  return null;
}

interface ApiFetchOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  timeoutMs?: number;
}

/** Browser-side fetch for our own /api routes. Never talks to the upstream API directly. */
export async function apiFetch<T>(url: string, options: ApiFetchOptions = {}): Promise<T> {
  const { body, timeoutMs = 20_000, headers, ...rest } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const method = (rest.method ?? "GET").toUpperCase();
  const mutating = method !== "GET" && method !== "HEAD";

  let response: Response;
  try {
    response = await fetch(url, {
      ...rest,
      cache: "no-store",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        // Required by our CSRF guard on every state-changing API request.
        ...(mutating ? { "X-Requested-With": "enders-autosell" } : {}),
        ...(headers ?? {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    clearTimeout(timer);
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiClientError(0, "timeout", "AutoSell took too long to respond. Please try again.");
    }
    throw new ApiClientError(
      0,
      "network_error",
      "Could not reach AutoSell. Check your internet connection and try again.",
    );
  }
  clearTimeout(timer);

  const retryAfterHeader = parseRetryAfterHeader(response.headers.get("retry-after"));
  let data: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  const record = data !== null && typeof data === "object" ? (data as Record<string, unknown>) : {};

  if (!response.ok) {
    const retryFromBody = Number(record.retryAfter);
    const retryAfter =
      retryAfterHeader ?? (Number.isFinite(retryFromBody) && retryFromBody >= 0 ? Math.ceil(retryFromBody) : null);
    const message =
      typeof record.message === "string" && record.message.trim()
        ? record.message
        : response.status === 429
          ? "Too many requests. Please wait a moment and try again."
          : "Something went wrong. Please try again.";
    throw new ApiClientError(
      response.status,
      typeof record.error === "string" ? record.error : "request_failed",
      message,
      retryAfter,
      data,
    );
  }

  if (data === null) {
    throw new ApiClientError(502, "bad_response", "AutoSell returned an unreadable response. Please try again.");
  }
  return data as T;
}

export function retryAfterSeconds(error: unknown, fallback = 15): number {
  if (error instanceof ApiClientError && error.retryAfter !== null) return Math.max(1, error.retryAfter);
  return fallback;
}
