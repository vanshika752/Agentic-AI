import { GoogleGenAI } from "@google/genai";
import { CATEGORIES, type Category } from "@/config/sources";
import type {
  Opportunity,
  OpportunityMode,
  OpportunityType,
  UnderstoodIntent,
} from "@/lib/types";
import { FriendlyApiError, type TinySearchResult } from "@/lib/tinyfish";

function extractJsonFromText<T>(rawText: string): T {
  let cleaned = rawText.trim();
  // Strip markdown code fences if present
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // Fallback: extract outermost JSON object or array
    const objStart = cleaned.indexOf("{");
    const arrStart = cleaned.indexOf("[");
    let start = -1;
    let end = -1;
    if (arrStart !== -1 && (objStart === -1 || arrStart < objStart)) {
      start = arrStart;
      end = cleaned.lastIndexOf("]");
    } else if (objStart !== -1) {
      start = objStart;
      end = cleaned.lastIndexOf("}");
    }
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    throw new SyntaxError("No valid JSON found in model response");
  }
}

function handleOpenRouterError(status: number, bodyText: string): never {
  if (status === 401 || status === 403) {
    throw new FriendlyApiError("Your API key looks wrong", 401);
  }
  if (status === 402) {
    throw new FriendlyApiError("Daily free limit reached", 402);
  }
  if (status === 429) {
    throw new FriendlyApiError("Too many requests, wait a minute", 429);
  }
  if (status >= 500) {
    throw new FriendlyApiError(
      "OpenRouter is temporarily busy. Please try again in a moment.",
      status
    );
  }
  throw new FriendlyApiError(`OpenRouter error (${status}): ${bodyText.slice(0, 200)}`, status);
}

async function generateJsonWithOpenRouter<T>(prompt: string, apiKey: string): Promise<T> {
  const model = process.env.OPENROUTER_MODEL?.trim() || "openrouter/free";

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "http://localhost:3000",
          "X-Title": "Opportunity Radar",
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "system",
              content:
                "You are a precise JSON API. Output ONLY valid JSON with no markdown fences, no commentary, and no extra text.",
            },
            { role: "user", content: prompt },
          ],
          temperature: 0.2,
        }),
        signal: AbortSignal.timeout(60_000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        if ((res.status === 429 || res.status >= 500) && attempt < 2) {
          const delayMs = attempt === 0 ? 1500 : 3000;
          console.warn(
            `[OpenRouter] Status ${res.status} on attempt ${attempt + 1}, retrying in ${delayMs}ms...`
          );
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
        handleOpenRouterError(res.status, errText);
      }

      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim()) {
        throw new SyntaxError("Empty response from OpenRouter");
      }

      return extractJsonFromText<T>(content);
    } catch (err) {
      if (err instanceof FriendlyApiError) throw err;
      if (err instanceof SyntaxError && attempt < 2) {
        console.warn(`[OpenRouter] Invalid JSON on attempt ${attempt + 1}, retrying...`);
        await new Promise((r) => setTimeout(r, 1000));
        continue;
      }
      if (err instanceof SyntaxError) {
        throw new FriendlyApiError("AI returned invalid JSON. Please try again.");
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      throw new FriendlyApiError(`Couldn't reach OpenRouter: ${msg}`);
    }
  }

  throw new FriendlyApiError("OpenRouter request failed after retries.");
}

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new FriendlyApiError("Your API key looks wrong", 401);
  }
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  const ai = new GoogleGenAI({ apiKey });
  return { ai, model };
}

function handleGeminiError(err: unknown): never {
  if (err instanceof FriendlyApiError) throw err;
  const msg = err instanceof Error ? err.message : String(err);
  const statusMatch = msg.match(/\b(401|402|403|429)\b/);
  const status = statusMatch ? Number(statusMatch[1]) : undefined;
  if (status === 401 || status === 403 || /api[_ ]?key/i.test(msg)) {
    throw new FriendlyApiError("Your API key looks wrong", 401);
  }
  if (status === 429 || /rate limit|quota/i.test(msg)) {
    throw new FriendlyApiError("Too many requests, wait a minute", 429);
  }
  throw new FriendlyApiError(`Gemini error: ${msg}`);
}

async function generateJson<T>(prompt: string): Promise<T> {
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (openRouterKey) {
    return generateJsonWithOpenRouter<T>(prompt, openRouterKey);
  }

  const { ai, model } = getGeminiClient();
  try {
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });
    const text = response.text ?? "";
    return JSON.parse(text) as T;
  } catch (err) {
    if (err instanceof SyntaxError) {
      console.error("[Gemini] Failed to parse JSON response:", err.message);
      throw new FriendlyApiError("AI returned invalid JSON. Please try again.");
    }
    handleGeminiError(err);
  }
}

export async function understandUserIntent(params: {
  lookingFor: string;
  profile: string;
  selectedCategories: Category[];
  todayIso: string;
}): Promise<UnderstoodIntent> {
  const { lookingFor, profile, selectedCategories, todayIso } = params;
  const categoryHint =
    selectedCategories.length > 0
      ? `The user explicitly selected these categories: ${selectedCategories.join(", ")}.`
      : `Choose the most relevant categories from: ${CATEGORIES.join(", ")}.`;

  const prompt = `You are an expert advisor for Indian college students looking for opportunities.
Today's date is ${todayIso}.

User is looking for:
${lookingFor}

Student profile:
${profile}

${categoryHint}

Return a JSON object with EXACTLY these fields:
{
  "categories": ["one or more from: Internships, Hackathons, Competitions, Scholarships, Fellowships, Open Source"],
  "keywords": ["5 to 8 specific keywords, e.g. machine learning, NLP, Python, stipend"],
  "skills": ["extracted technical or domain skills from profile and query"],
  "level": "1st year | 2nd year | 3rd year | final year | graduate",
  "location_preference": "remote | <city> | any",
  "search_queries": ["5 short, specific search queries combining keywords with opportunity words like 'internship apply', 'hackathon registration open', 'scholarship 2026-27 last date', 'fellowship 2027 apply'"]
}`;

  const raw = await generateJson<Partial<UnderstoodIntent>>(prompt);

  const validCats = (raw.categories ?? []).filter((c): c is Category =>
    CATEGORIES.includes(c as Category)
  );
  const categories: Category[] =
    selectedCategories.length > 0
      ? selectedCategories
      : validCats.length > 0
        ? validCats
        : ["Internships", "Hackathons"];

  return {
    categories,
    keywords: Array.isArray(raw.keywords) ? raw.keywords.slice(0, 8) : [],
    skills: Array.isArray(raw.skills) ? raw.skills : [],
    level: raw.level || "3rd year",
    location_preference: raw.location_preference || "any",
    search_queries: Array.isArray(raw.search_queries)
      ? raw.search_queries.slice(0, 5)
      : [lookingFor],
  };
}

export interface TriagedUrl {
  url: string;
  reason: string;
}

export async function triageSearchResults(params: {
  results: TinySearchResult[];
  keywords: string[];
  todayIso: string;
}): Promise<TriagedUrl[]> {
  if (params.results.length === 0) return [];

  const compact = params.results.map((r, i) => ({
    index: i,
    title: r.title,
    snippet: r.snippet,
    url: r.url,
    date: r.date ?? null,
  }));

  const prompt = `You are triaging web search results for an Indian college student.
Today's date is ${params.todayIso}.
Target keywords: ${params.keywords.join(", ")}

Search results:
${JSON.stringify(compact, null, 2)}

Pick the 8 most promising URLs that look like a SPECIFIC opportunity page or a live listing page.
Reject listicles ("top 10", "best", "how to", "tips"), news recaps, winners/results pages, and anything clearly past its date.

Return a JSON array of up to 8 objects:
[
  { "url": "https://...", "reason": "short reason why this looks live and relevant" }
]`;

  const parsed = await generateJson<TriagedUrl[]>(prompt);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((item) => typeof item?.url === "string" && item.url.startsWith("http"))
    .slice(0, 8);
}

interface RawExtractedOpportunity {
  title?: string;
  organization?: string;
  type?: string;
  mode?: string;
  location?: string;
  deadline_text?: string;
  deadline_iso?: string | null;
  eligibility?: string;
  stipend_or_prize?: string | null;
  link?: string;
  evidence?: string;
  keyword_matches?: string[];
  fit_score?: number;
  why_it_fits?: string;
}

const VALID_TYPES: OpportunityType[] = [
  "Internship",
  "Hackathon",
  "Competition",
  "Scholarship",
  "Fellowship",
  "Open Source",
];

const VALID_MODES: OpportunityMode[] = [
  "Online",
  "In-person",
  "Hybrid",
  "Remote",
  "Unknown",
];

export async function extractOpportunitiesFromPage(params: {
  pageText: string;
  pageUrl: string;
  sourceName: string;
  todayIso: string;
  keywords: string[];
  profile: string;
}): Promise<Opportunity[]> {
  const truncatedText = params.pageText.slice(0, 20000);
  if (truncatedText.trim().length < 50) return [];

  const prompt = `Today's date: ${params.todayIso}
Page URL: ${params.pageUrl}
Source Name: ${params.sourceName}
Target Keywords: ${params.keywords.join(", ")}
Student Profile: ${params.profile}

Extract ONLY real, specific opportunities that are currently open or upcoming as of today. Ignore ads, navigation, and expired items. If the page only shows past dates or the program is between cycles, return an empty array. NEVER invent or guess deadlines. Return a JSON array, max 10 items:
[{ "title": "...", "organization": "...", "type": "Internship|Hackathon|Competition|Scholarship|Fellowship|Open Source", "mode": "Online|In-person|Hybrid|Remote|Unknown", "location": "...", "deadline_text": "...", "deadline_iso": "YYYY-MM-DD or null", "eligibility": "one line", "stipend_or_prize": "string or null", "link": "the specific opportunity URL if present in the page, otherwise the page URL", "evidence": "short quote from the page showing the deadline or open status", "keyword_matches": ["which user keywords it matches"], "fit_score": 1-10, "why_it_fits": "one sentence written directly to the student" }]

Page content:
${truncatedText}`;

  try {
    const rawList = await generateJson<RawExtractedOpportunity[]>(prompt);
    if (!Array.isArray(rawList)) return [];

    return rawList
      .filter((item) => item && typeof item.title === "string" && item.title.trim().length > 0)
      .slice(0, 10)
      .map((item, idx) => {
        const type = VALID_TYPES.includes(item.type as OpportunityType)
          ? (item.type as OpportunityType)
          : "Internship";
        const mode = VALID_MODES.includes(item.mode as OpportunityMode)
          ? (item.mode as OpportunityMode)
          : "Unknown";
        const deadlineIso =
          typeof item.deadline_iso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.deadline_iso)
            ? item.deadline_iso
            : null;
        const link =
          typeof item.link === "string" && item.link.startsWith("http")
            ? item.link
            : params.pageUrl;
        const fitScore =
          typeof item.fit_score === "number"
            ? Math.min(10, Math.max(1, Math.round(item.fit_score)))
            : 5;

        return {
          id: `${params.sourceName}-${idx}-${Buffer.from(item.title!).toString("base64").slice(0, 8)}`,
          title: item.title!.trim(),
          organization: (item.organization || params.sourceName).trim(),
          type,
          mode,
          location: (item.location || "India / Remote").trim(),
          deadline_text: (item.deadline_text || "Not specified").trim(),
          deadline_iso: deadlineIso,
          eligibility: (item.eligibility || "Check official page").trim(),
          stipend_or_prize: item.stipend_or_prize ? String(item.stipend_or_prize).trim() : null,
          link,
          evidence: (item.evidence || "").trim(),
          keyword_matches: Array.isArray(item.keyword_matches) ? item.keyword_matches : [],
          fit_score: fitScore,
          why_it_fits: (item.why_it_fits || "Matches your profile and interests.").trim(),
          source_name: params.sourceName,
          source_url: params.pageUrl,
        };
      });
  } catch (err) {
    // Re-throw auth / rate-limit errors so user sees friendly message,
    // otherwise log and skip this page without crashing the whole pipeline.
    if (err instanceof FriendlyApiError && (err.status === 401 || err.status === 402 || err.status === 429)) {
      throw err;
    }
    console.warn(`[Gemini Extract] Skipping ${params.pageUrl} due to error:`, err);
    return [];
  }
}
