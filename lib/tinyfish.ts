import { createLimiter } from "@/lib/concurrency";
import { getCachedPage, setCachedPage } from "@/lib/cache";

const SEARCH_ENDPOINT = "https://api.search.tinyfish.ai";
const FETCH_ENDPOINT = "https://api.fetch.tinyfish.ai";

const tinyfishLimiter = createLimiter(4);
let loggedFirstSearchResponse = false;

export class FriendlyApiError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "FriendlyApiError";
    this.status = status;
  }
}

export function mapHttpError(status: number, service: "TinyFish" | "Gemini"): FriendlyApiError {
  if (status === 401 || status === 403) {
    return new FriendlyApiError("Your API key looks wrong", status);
  }
  if (status === 429) {
    return new FriendlyApiError("Too many requests, wait a minute", status);
  }
  if (status === 402) {
    return new FriendlyApiError("Daily free limit reached", status);
  }
  return new FriendlyApiError(`${service} returned an error (${status})`, status);
}

function getTinyFishKey(): string {
  const key = process.env.TINYFISH_API_KEY?.trim();
  if (!key) {
    throw new FriendlyApiError("Your API key looks wrong", 401);
  }
  return key;
}

async function fetchWithRetry429(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const attempt = async () => {
    try {
      return await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[TinyFish] Network/timeout error for ${url}:`, msg);
      throw new FriendlyApiError("Couldn't reach TinyFish");
    }
  };

  let res = await attempt();
  if (res.status === 429) {
    console.warn("[TinyFish] Received 429, retrying once after 3 seconds...");
    await new Promise((r) => setTimeout(r, 3000));
    res = await attempt();
  }

  if (!res.ok) {
    throw mapHttpError(res.status, "TinyFish");
  }
  return res;
}

export interface TinySearchResult {
  position?: number;
  title: string;
  snippet: string;
  url: string;
  site_name?: string;
  date?: string;
}

export interface TinySearchParams {
  query: string;
  location?: string;
  language?: string;
  after_date?: string;
  include_domains?: string[];
  exclude_domains?: string[];
}

export async function tinySearch(params: TinySearchParams): Promise<TinySearchResult[]> {
  return tinyfishLimiter(async () => {
    const apiKey = getTinyFishKey();
    const qs = new URLSearchParams();
    qs.set("query", params.query);
    qs.set("location", params.location ?? "IN");
    qs.set("language", params.language ?? "en");
    if (params.after_date) {
      qs.set("after_date", params.after_date);
    }
    if (params.include_domains && params.include_domains.length > 0) {
      qs.set("include_domains", params.include_domains.join(","));
    }
    if (params.exclude_domains && params.exclude_domains.length > 0) {
      qs.set("exclude_domains", params.exclude_domains.join(","));
    }

    const url = `${SEARCH_ENDPOINT}?${qs.toString()}`;
    const res = await fetchWithRetry429(
      url,
      {
        method: "GET",
        headers: {
          "X-API-Key": apiKey,
        },
      },
      15_000
    );

    const data = await res.json();
    if (!loggedFirstSearchResponse) {
      loggedFirstSearchResponse = true;
      console.log(
        "[TinyFish Search] Raw response of first call:",
        JSON.stringify(data, null, 2).slice(0, 3000)
      );
    }

    return Array.isArray(data?.results) ? data.results : [];
  });
}

export interface FetchedPageResult {
  url: string;
  title: string;
  text: string;
  status: "ok" | "thin" | "failed";
  error?: string;
}

export async function tinyFetchBatch(urls: string[]): Promise<Map<string, FetchedPageResult>> {
  const output = new Map<string, FetchedPageResult>();
  const uncached: string[] = [];

  for (const url of urls) {
    const cached = getCachedPage(url);
    if (cached) {
      const status = cached.text.length >= 500 ? "ok" : "thin";
      console.log(`[Cache HIT] ${url} (${cached.text.length} chars, ${status})`);
      output.set(url, {
        url,
        title: cached.title,
        text: cached.text,
        status,
      });
    } else {
      uncached.push(url);
    }
  }

  if (uncached.length === 0) {
    return output;
  }

  // Split into batches of max 10 URLs
  const batches: string[][] = [];
  for (let i = 0; i < uncached.length; i += 10) {
    batches.push(uncached.slice(i, i + 10));
  }

  await Promise.all(
    batches.map((batch) =>
      tinyfishLimiter(async () => {
        const apiKey = getTinyFishKey();
        const res = await fetchWithRetry429(
          FETCH_ENDPOINT,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-API-Key": apiKey,
            },
            body: JSON.stringify({ urls: batch }),
          },
          150_000
        );

        const data = await res.json();
        const results = Array.isArray(data?.results) ? data.results : [];
        const errors = Array.isArray(data?.errors) ? data.errors : [];

        for (const item of results) {
          const itemUrl = item.url;
          const text = typeof item.text === "string" ? item.text : "";
          const title = typeof item.title === "string" ? item.title : "";
          const status: "ok" | "thin" = text.length >= 500 ? "ok" : "thin";
          console.log(`[TinyFetch] ${itemUrl} -> ${status} (${text.length} chars)`);
          setCachedPage(itemUrl, title, text);
          output.set(itemUrl, {
            url: itemUrl,
            title,
            text,
            status,
          });
        }

        for (const errItem of errors) {
          const errUrl = errItem.url;
          console.warn(
            `[TinyFetch] Failed ${errUrl}: ${errItem.error ?? "unknown error"} (status ${errItem.status ?? "?"})`
          );
          output.set(errUrl, {
            url: errUrl,
            title: "",
            text: "",
            status: "failed",
            error: errItem.error ?? "Fetch failed",
          });
        }

        // Ensure every requested URL has an entry
        for (const reqUrl of batch) {
          if (!output.has(reqUrl)) {
            output.set(reqUrl, {
              url: reqUrl,
              title: "",
              text: "",
              status: "failed",
              error: "Missing from TinyFetch response",
            });
          }
        }
      })
    )
  );

  return output;
}
