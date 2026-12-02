"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  Clock,
  Loader2,
  Moon,
  Radar,
  Search,
  Sparkles,
  Sun,
} from "lucide-react";
import { CATEGORIES, type Category } from "@/config/sources";
import type {
  Opportunity,
  OpportunityType,
  PipelineStepId,
  RadarSSEEvent,
  SourceReport,
  UnderstoodIntent,
} from "@/lib/types";
import { OpportunityCard, daysUntilDeadline } from "@/components/OpportunityCard";
import { SourcesPanel } from "@/components/SourcesPanel";

const PROGRESS_STEPS: Array<{ id: PipelineStepId; label: string }> = [
  { id: "understand", label: "Understanding you" },
  { id: "gather", label: "Searching trusted sites" },
  { id: "fetch", label: "Reading pages" },
  { id: "extract", label: "Matching" },
  { id: "done", label: "Done" },
];

const EXAMPLES = [
  {
    label: "Paid AI/ML internship, 3rd year B.Tech",
    lookingFor: "Paid AI/ML or data science internship, remote or Bangalore/Hyderabad",
    profile:
      "3rd year B.Tech CSE student in Pune. Skills: Python, PyTorch, scikit-learn, SQL, FastAPI. Interested in NLP and applied machine learning.",
    categories: ["Internships"] as Category[],
  },
  {
    label: "Hackathons for beginners in web dev",
    lookingFor: "Beginner-friendly web development or AI hackathons, online or in India",
    profile:
      "2nd year B.Tech IT student in Delhi NCR. Skills: React, Next.js, TypeScript, Tailwind CSS, Node.js. Looking to build projects and win prizes.",
    categories: ["Hackathons"] as Category[],
  },
  {
    label: "Scholarships for engineering students",
    lookingFor: "Scholarships and financial aid for undergraduate engineering students in India",
    profile:
      "1st year B.E. Computer Engineering student from Maharashtra. Strong academic record (9.1 CGPA), interested in merit-cum-means scholarships and fellowships.",
    categories: ["Scholarships", "Fellowships"] as Category[],
  },
];

interface ReadingPill {
  url: string;
  sourceName: string;
  status: "fetching" | "ok" | "thin" | "failed";
}

export default function HomePage() {
  const [darkMode, setDarkMode] = useState(false);
  const [lookingFor, setLookingFor] = useState("");
  const [profile, setProfile] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<Category[]>([]);

  const [isSearching, setIsSearching] = useState(false);
  const [currentStep, setCurrentStep] = useState<PipelineStepId | null>(null);
  const [completedSteps, setCompletedSteps] = useState<Set<PipelineStepId>>(new Set());
  const [stepMessage, setStepMessage] = useState("");
  const [understood, setUnderstood] = useState<UnderstoodIntent | null>(null);
  const [readingPills, setReadingPills] = useState<ReadingPill[]>([]);

  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [sources, setSources] = useState<SourceReport[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Result filters
  const [typeFilter, setTypeFilter] = useState<OpportunityType | "All">("All");
  const [closingSoonOnly, setClosingSoonOnly] = useState(false);
  const [sortBy, setSortBy] = useState<"fit" | "deadline">("fit");

  useEffect(() => {
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    setDarkMode(prefersDark);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  const toggleCategory = (cat: Category) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const applyExample = (ex: (typeof EXAMPLES)[number]) => {
    setLookingFor(ex.lookingFor);
    setProfile(ex.profile);
    setSelectedCategories(ex.categories);
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookingFor.trim() || isSearching) return;

    setIsSearching(true);
    setHasSearched(true);
    setErrorMsg(null);
    setCurrentStep("understand");
    setCompletedSteps(new Set());
    setStepMessage("Starting Opportunity Radar...");
    setUnderstood(null);
    setReadingPills([]);
    setOpportunities([]);
    setSources([]);
    setTypeFilter("All");
    setClosingSoonOnly(false);

    try {
      const response = await fetch("/api/radar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lookingFor,
          profile,
          categories: selectedCategories,
        }),
      });

      if (!response.ok || !response.body) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to connect to Opportunity Radar.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const stepOrder: PipelineStepId[] = [
        "understand",
        "gather",
        "fetch",
        "extract",
        "done",
      ];

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";

        for (const part of parts) {
          const line = part
            .split("\n")
            .find((l) => l.startsWith("data: "));
          if (!line) continue;

          const event = JSON.parse(line.slice(6)) as RadarSSEEvent;

          if (event.type === "step") {
            setCurrentStep(event.step);
            setStepMessage(event.message);
            const idx = stepOrder.indexOf(event.step);
            setCompletedSteps((prev) => {
              const next = new Set(prev);
              for (let i = 0; i < idx; i++) {
                next.add(stepOrder[i]);
              }
              if (event.step === "done") {
                next.add("done");
              }
              return next;
            });
          } else if (event.type === "understood") {
            setUnderstood(event.data);
          } else if (event.type === "reading") {
            setReadingPills((prev) => {
              const idx = prev.findIndex((p) => p.url === event.url);
              if (idx >= 0) {
                const updated = [...prev];
                updated[idx] = {
                  url: event.url,
                  sourceName: event.sourceName,
                  status: event.status,
                };
                return updated;
              }
              return [
                ...prev,
                {
                  url: event.url,
                  sourceName: event.sourceName,
                  status: event.status,
                },
              ];
            });
          } else if (event.type === "result") {
            setOpportunities(event.opportunities);
            setSources(event.sources);
          } else if (event.type === "error") {
            setErrorMsg(event.message);
          }
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setIsSearching(false);
    }
  };

  const availableTypes = useMemo(() => {
    const types = new Set<OpportunityType>();
    for (const o of opportunities) types.add(o.type);
    return Array.from(types);
  }, [opportunities]);

  const filteredOpportunities = useMemo(() => {
    let list = [...opportunities];

    if (typeFilter !== "All") {
      list = list.filter((o) => o.type === typeFilter);
    }

    if (closingSoonOnly) {
      list = list.filter((o) => {
        const d = daysUntilDeadline(o.deadline_iso);
        return d !== null && d >= 0 && d <= 7;
      });
    }

    if (sortBy === "deadline") {
      list.sort((a, b) => {
        if (a.deadline_iso && b.deadline_iso) {
          return a.deadline_iso.localeCompare(b.deadline_iso);
        }
        if (a.deadline_iso && !b.deadline_iso) return -1;
        if (!a.deadline_iso && b.deadline_iso) return 1;
        return b.fit_score - a.fit_score;
      });
    } else {
      list.sort((a, b) => b.fit_score - a.fit_score);
    }

    return list;
  }, [opportunities, typeFilter, closingSoonOnly, sortBy]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar */}
      <header className="border-b border-slate-200/70 bg-white/80 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-900/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Radar className="h-5 w-5" />
            </div>
            <span className="text-base font-bold tracking-tight">
              Opportunity Radar
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDarkMode((v) => !v)}
            aria-label="Toggle dark mode"
            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
        {/* Hero */}
        <section className="mx-auto max-w-3xl text-center">
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl dark:text-white">
            Opportunity Radar
          </h1>
          <p className="mt-2 text-base text-slate-600 dark:text-slate-400">
            Live opportunities from 20 trusted sources, matched to you
          </p>
        </section>

        {/* Search Form */}
        <form
          onSubmit={handleSearch}
          className="mx-auto mt-8 max-w-3xl rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="space-y-4">
            <div>
              <label
                htmlFor="lookingFor"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
              >
                What are you looking for?
              </label>
              <input
                id="lookingFor"
                type="text"
                required
                value={lookingFor}
                onChange={(e) => setLookingFor(e.target.value)}
                placeholder='e.g. "paid ML internship, remote, or AI hackathons"'
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:focus:border-indigo-400 dark:focus:bg-slate-800"
              />
            </div>

            <div>
              <label
                htmlFor="profile"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
              >
                About you
              </label>
              <textarea
                id="profile"
                rows={3}
                value={profile}
                onChange={(e) => setProfile(e.target.value)}
                placeholder="Course, year, college/city, skills, interests (e.g. 3rd year B.Tech CSE in Bengaluru, Python, React, ML...)"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:focus:border-indigo-400 dark:focus:bg-slate-800"
              />
            </div>

            {/* Category Chips */}
            <div>
              <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Categories
              </span>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCategories([])}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                    selectedCategories.length === 0
                      ? "bg-indigo-600 text-white shadow-xs"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  }`}
                >
                  All
                </button>
                {CATEGORIES.map((cat) => {
                  const active = selectedCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                        active
                          ? "bg-indigo-600 text-white shadow-xs"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick Examples */}
            <div className="pt-1">
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                Try an example:
              </span>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex.label}
                    type="button"
                    onClick={() => applyExample(ex)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600 transition hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:border-indigo-600 dark:hover:text-indigo-400"
                  >
                    {ex.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={isSearching || !lookingFor.trim()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-indigo-500 dark:hover:bg-indigo-600"
            >
              {isSearching ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Scanning live opportunities...
                </>
              ) : (
                <>
                  <Search className="h-4 w-4" />
                  Find opportunities
                </>
              )}
            </button>
          </div>
        </form>

        {/* Error Alert */}
        {errorMsg && (
          <div className="mx-auto mt-6 flex max-w-3xl items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircle className="h-5 w-5 shrink-0 text-red-500" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Live Progress Tracker */}
        {(isSearching || currentStep !== null) && (
          <section className="mx-auto mt-6 max-w-3xl rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {PROGRESS_STEPS.map((step, index) => {
                const isDone = completedSteps.has(step.id);
                const isActive = currentStep === step.id && !isDone;
                return (
                  <div key={step.id} className="flex items-center gap-2">
                    <div
                      className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                        isDone
                          ? "bg-emerald-500 text-white"
                          : isActive
                            ? "bg-indigo-600 text-white"
                            : "bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500"
                      }`}
                    >
                      {isDone ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : isActive ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        index + 1
                      )}
                    </div>
                    <span
                      className={`text-xs font-medium ${
                        isDone || isActive
                          ? "text-slate-900 dark:text-slate-100"
                          : "text-slate-400 dark:text-slate-500"
                      }`}
                    >
                      {step.label}
                    </span>
                  </div>
                );
              })}
            </div>

            {stepMessage && (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                {stepMessage}
              </p>
            )}

            {/* Extracted Keywords */}
            {understood && understood.keywords.length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                  AI understood ({understood.level} · {understood.location_preference}):
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {understood.keywords.map((kw) => (
                    <span
                      key={kw}
                      className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                    >
                      {kw}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Reading Pages Pills */}
            {readingPills.length > 0 && (
              <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                <p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                  Pages ({readingPills.length}):
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {readingPills.map((pill) => {
                    const dotColor =
                      pill.status === "ok"
                        ? "bg-emerald-500"
                        : pill.status === "thin"
                          ? "bg-amber-500"
                          : pill.status === "failed"
                            ? "bg-red-500"
                            : "bg-indigo-500 animate-pulse";
                    return (
                      <span
                        key={pill.url}
                        title={pill.url}
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
                        {pill.sourceName}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Results Section */}
        {hasSearched && !isSearching && !errorMsg && (
          <section className="mt-8">
            {/* Filters Bar */}
            {opportunities.length > 0 && (
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTypeFilter("All")}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                      typeFilter === "All"
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    All ({opportunities.length})
                  </button>
                  {availableTypes.map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setTypeFilter(type)}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                        typeFilter === type
                          ? "bg-indigo-600 text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {type}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setClosingSoonOnly((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
                      closingSoonOnly
                        ? "border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    Closing soon
                  </button>

                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as "fit" | "deadline")}
                    aria-label="Sort opportunities"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <option value="fit">Sort: Best match</option>
                    <option value="deadline">Sort: Nearest deadline</option>
                  </select>
                </div>
              </div>
            )}

            {/* Cards Grid or Empty State */}
            {filteredOpportunities.length > 0 ? (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {filteredOpportunities.map((opp) => (
                  <OpportunityCard key={opp.id} opp={opp} />
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
                <p className="text-base font-semibold text-slate-800 dark:text-slate-200">
                  No currently open opportunities matched your filters.
                </p>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Try broadening your keywords, selecting &ldquo;All&rdquo; categories, or toggling off &ldquo;Closing soon&rdquo;.
                </p>
              </div>
            )}

            {/* Collapsible Sources Panel */}
            <SourcesPanel sources={sources} />
          </section>
        )}
      </main>
    </div>
  );
}
