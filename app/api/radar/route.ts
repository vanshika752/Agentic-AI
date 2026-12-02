import { NextRequest } from "next/server";
import { CATEGORIES, TRUSTED_SOURCES, type Category } from "@/config/sources";
import { createLimiter } from "@/lib/concurrency";
import {
  extractOpportunitiesFromPage,
  triageSearchResults,
  understandUserIntent,
} from "@/lib/gemini";
import {
  FriendlyApiError,
  tinyFetchBatch,
  tinySearch,
  type TinySearchResult,
} from "@/lib/tinyfish";
import type {
  Opportunity,
  RadarInput,
  RadarSSEEvent,
  SourceReport,
  SourceStatus,
} from "@/lib/types";
import { validateAndRankOpportunities } from "@/lib/validate";

export const runtime = "nodejs";
export const maxDuration = 300;

function getIstDateIso(offsetDays = 0): string {
  const now = new Date();
  // Shift to IST (UTC+5:30)
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000 + offsetDays * 86400 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function slugifyKeyword(keyword: string): string {
  return keyword
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function getDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

function matchSourceName(url: string): string {
  const domain = getDomain(url);
  const found = TRUSTED_SOURCES.find(
    (s) => domain === s.domain || domain.endsWith(`.${s.domain}`)
  );
  return found ? found.name : domain || "Web Search";
}

function dedupeAndCapSearchResults(
  lists: TinySearchResult[][],
  maxPerDomain = 3
): TinySearchResult[] {
  const seenUrls = new Set<string>();
  const domainCounts = new Map<string, number>();
  const merged: TinySearchResult[] = [];

  for (const list of lists) {
    for (const item of list) {
      if (!item?.url || seenUrls.has(item.url)) continue;
      const domain = getDomain(item.url);
      const count = domainCounts.get(domain) ?? 0;
      if (count >= maxPerDomain) continue;
      seenUrls.add(item.url);
      domainCounts.set(domain, count + 1);
      merged.push(item);
    }
  }
  return merged;
}

const EXCLUDED_OPEN_WEB_DOMAINS = [
  "instagram.com",
  "facebook.com",
  "x.com",
  "twitter.com",
  "linkedin.com",
  "youtube.com",
  "reddit.com",
  "pinterest.com",
  "quora.com",
  "medium.com",
];

export async function POST(req: NextRequest) {
  let body: RadarInput;
  try {
    body = (await req.json()) as RadarInput;
  } catch {
    return new Response(JSON.stringify({ error: "Invalid request body" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const lookingFor = (body.lookingFor || "").trim();
  const profile = (body.profile || "").trim();
  const selectedCategories = Array.isArray(body.categories)
    ? body.categories.filter((c): c is Category => CATEGORIES.includes(c))
    : [];

  if (!lookingFor) {
    return new Response(
      JSON.stringify({ error: "Please tell us what you are looking for." }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: RadarSSEEvent) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };

      try {
        const todayIso = getIstDateIso(0);
        const afterDateIso = getIstDateIso(-60);
        console.log(`\n========== [Radar] Starting run (${todayIso}) ==========`);
        console.log(`[Radar] lookingFor: "${lookingFor}"`);
        console.log(`[Radar] selectedCategories:`, selectedCategories.length ? selectedCategories : "All");

        // STEP 1 - UNDERSTAND
        send({
          type: "step",
          step: "understand",
          message: "Understanding your profile and goals...",
        });

        const understood = await understandUserIntent({
          lookingFor,
          profile: profile || "Indian college student",
          selectedCategories,
          todayIso,
        });

        console.log("[Step 1 - Understand] Categories:", understood.categories);
        console.log("[Step 1 - Understand] Keywords:", understood.keywords);
        console.log("[Step 1 - Understand] Queries:", understood.search_queries);

        send({ type: "understood", data: understood });

        // STEP 2 - GATHER
        send({
          type: "step",
          step: "gather",
          message: "Searching trusted sites...",
        });

        const activeSources = TRUSTED_SOURCES.filter((s) =>
          understood.categories.includes(s.category)
        );
        const includeDomains = Array.from(new Set(activeSources.map((s) => s.domain)));

        // Run A (keyword search) and B (prepare listing URLs) in parallel
        const searchPromises = understood.search_queries.map((q) =>
          tinySearch({
            query: q,
            location: "IN",
            language: "en",
            after_date: afterDateIso,
            include_domains: includeDomains,
          }).catch((err) => {
            if (err instanceof FriendlyApiError && (err.status === 401 || err.status === 402 || err.status === 429)) {
              throw err;
            }
            console.warn(`[Step 2A] Search failed for query "${q}":`, err);
            return [] as TinySearchResult[];
          })
        );

        const bestQuery = understood.search_queries[0] || lookingFor;
        const openWebPromise = tinySearch({
          query: bestQuery,
          location: "IN",
          language: "en",
          after_date: afterDateIso,
          exclude_domains: EXCLUDED_OPEN_WEB_DOMAINS,
        }).catch((err) => {
          if (err instanceof FriendlyApiError && (err.status === 401 || err.status === 402 || err.status === 429)) {
            throw err;
          }
          console.warn("[Step 2A] Open-web search failed:", err);
          return [] as TinySearchResult[];
        });

        // Internshala keyword URLs (optional, ignored if thin/failed)
        const internshalaKeywordUrls: string[] = [];
        if (understood.categories.includes("Internships")) {
          for (const kw of understood.keywords.slice(0, 2)) {
            const slug = slugifyKeyword(kw);
            if (slug) {
              internshalaKeywordUrls.push(
                `https://internshala.com/internships/${slug}-internship/`
              );
            }
          }
        }

        const allSearchLists = await Promise.all([...searchPromises, openWebPromise]);
        const mergedSearchResults = dedupeAndCapSearchResults(allSearchLists, 3);
        console.log(
          `[Step 2 - Gather] Found ${mergedSearchResults.length} unique search results across ${includeDomains.length} trusted domains + open web.`
        );

        // STEP 3 - TRIAGE SEARCH RESULTS
        const triaged = await triageSearchResults({
          results: mergedSearchResults,
          keywords: understood.keywords,
          todayIso,
        });
        console.log("[Step 3 - Triage] Selected URLs:");
        for (const t of triaged) {
          console.log(`  - ${t.url} (${t.reason})`);
        }

        // STEP 4 - FETCH
        send({
          type: "step",
          step: "fetch",
          message: "Reading live opportunity pages...",
        });

        const urlsToFetchMap = new Map<string, string>(); // url -> sourceName
        for (const src of activeSources) {
          urlsToFetchMap.set(src.url, src.name);
        }
        for (const kwUrl of internshalaKeywordUrls) {
          if (!urlsToFetchMap.has(kwUrl)) {
            urlsToFetchMap.set(kwUrl, "Internshala");
          }
        }
        for (const t of triaged) {
          if (!urlsToFetchMap.has(t.url)) {
            urlsToFetchMap.set(t.url, matchSourceName(t.url));
          }
        }

        const urlsToFetch = Array.from(urlsToFetchMap.keys());
        for (const url of urlsToFetch) {
          send({
            type: "reading",
            url,
            sourceName: urlsToFetchMap.get(url) || "Web",
            status: "fetching",
          });
        }

        const fetchedMap = await tinyFetchBatch(urlsToFetch);

        for (const url of urlsToFetch) {
          const fetched = fetchedMap.get(url);
          const status = fetched?.status ?? "failed";
          console.log(
            `[Step 4 - Fetch] ${urlsToFetchMap.get(url)} | ${url} | ${status} | ${fetched?.text.length ?? 0} chars`
          );
          send({
            type: "reading",
            url,
            sourceName: urlsToFetchMap.get(url) || "Web",
            status,
          });
        }

        // STEP 5 - EXTRACT AND MATCH
        send({
          type: "step",
          step: "extract",
          message: "Extracting & matching opportunities...",
        });

        const geminiLimiter = createLimiter(4);
        const extractedByUrl = new Map<string, Opportunity[]>();

        const pagesToExtract = urlsToFetch.filter((url) => {
          const fetched = fetchedMap.get(url);
          return fetched && fetched.status !== "failed" && fetched.text.trim().length >= 100;
        });

        await Promise.all(
          pagesToExtract.map((url) =>
            geminiLimiter(async () => {
              const fetched = fetchedMap.get(url)!;
              const sourceName = urlsToFetchMap.get(url) || matchSourceName(url);
              const items = await extractOpportunitiesFromPage({
                pageText: fetched.text,
                pageUrl: url,
                sourceName,
                todayIso,
                keywords: understood.keywords,
                profile: profile || lookingFor,
              });
              console.log(
                `[Step 5 - Extract] ${sourceName} (${url}) -> ${items.length} items`
              );
              extractedByUrl.set(url, items);
            })
          )
        );

        const allExtracted: Opportunity[] = [];
        for (const items of extractedByUrl.values()) {
          allExtracted.push(...items);
        }

        // STEP 6 - VALIDATE AND RANK
        const { opportunities, droppedExpiredCount } = validateAndRankOpportunities(
          allExtracted,
          todayIso
        );

        console.log(
          `[Step 6 - Validate] Raw extracted: ${allExtracted.length}, Dropped expired: ${droppedExpiredCount}, Final ranked: ${opportunities.length}`
        );

        // Build source reports for all 20 sources
        const sourcesReport: SourceReport[] = TRUSTED_SOURCES.map((src) => {
          const isUsed = activeSources.some((a) => a.url === src.url);
          if (!isUsed) {
            return {
              ...src,
              status: "unused" as SourceStatus,
              chars: 0,
              opportunitiesCount: 0,
            };
          }
          const fetched = fetchedMap.get(src.url);
          const status: SourceStatus = fetched?.status ?? "failed";
          const chars = fetched?.text.length ?? 0;
          const opportunitiesCount = opportunities.filter(
            (o) => o.source_name === src.name
          ).length;

          return {
            ...src,
            status,
            chars,
            opportunitiesCount,
          };
        });

        send({
          type: "step",
          step: "done",
          message: "Done!",
        });

        send({
          type: "result",
          opportunities,
          sources: sourcesReport,
          stats: {
            searchResultsCount: mergedSearchResults.length,
            triagedUrlsCount: triaged.length,
            pagesFetched: urlsToFetch.length,
            extractedRawCount: allExtracted.length,
            droppedExpiredCount,
            finalCount: opportunities.length,
          },
        });
      } catch (err) {
        console.error("[Radar Pipeline Error]", err);
        const message =
          err instanceof FriendlyApiError
            ? err.message
            : "Something went wrong while searching. Please try again.";
        const code = err instanceof FriendlyApiError ? err.status : undefined;
        send({ type: "error", message, code });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
