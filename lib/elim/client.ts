/**
 * Minimal client for Elim (elim.asia): Product API v2 and Order API v1 share one base URL and key.
 * Auth is the `x-api-key` header. Responses may be wrapped in `{ data }`; callers get the inner value.
 */
export interface ElimConfig {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class ElimApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
    this.name = "ElimApiError";
  }
}

export class ElimClient {
  constructor(private readonly cfg: ElimConfig) {}

  async request(method: "GET" | "POST", path: string, body?: unknown): Promise<unknown> {
    const url = new URL(path.replace(/^\//, ""), this.cfg.baseUrl.endsWith("/") ? this.cfg.baseUrl : `${this.cfg.baseUrl}/`);
    const res = await (this.cfg.fetchImpl ?? fetch)(url, {
      method,
      headers: { "x-api-key": this.cfg.apiKey, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 20_000),
    });
    const json: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = typeof json === "object" && json && "message" in json ? String((json as { message: unknown }).message) : res.statusText;
      throw new ElimApiError(`Elim ${method} ${url.pathname} failed (${res.status}): ${msg}`.slice(0, 500), res.status, json);
    }
    return json && typeof json === "object" && "data" in json && !("items" in json) ? (json as { data: unknown }).data : json;
  }
}
