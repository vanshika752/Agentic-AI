"use client";

import {
  Calendar,
  ExternalLink,
  MapPin,
  Award,
  CheckCircle2,
} from "lucide-react";
import type { Opportunity, OpportunityType } from "@/lib/types";

const TYPE_BADGE_STYLES: Record<OpportunityType, string> = {
  Internship:
    "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800",
  Hackathon:
    "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800",
  Competition:
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
  Scholarship:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
  Fellowship:
    "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800",
  "Open Source":
    "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800",
};

export function daysUntilDeadline(deadlineIso: string | null): number | null {
  if (!deadlineIso) return null;
  const now = new Date();
  const istNow = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const todayStr = istNow.toISOString().slice(0, 10);
  const todayMs = Date.parse(`${todayStr}T00:00:00Z`);
  const targetMs = Date.parse(`${deadlineIso}T00:00:00Z`);
  if (Number.isNaN(targetMs)) return null;
  return Math.round((targetMs - todayMs) / 86400000);
}

export function OpportunityCard({ opp }: { opp: Opportunity }) {
  const daysLeft = daysUntilDeadline(opp.deadline_iso);
  const isClosingSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 7;

  const scoreRingStyle =
    opp.fit_score >= 8
      ? "bg-emerald-50 text-emerald-700 ring-emerald-500/40 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-500/50"
      : opp.fit_score >= 5
        ? "bg-amber-50 text-amber-700 ring-amber-500/40 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-500/50"
        : "bg-slate-100 text-slate-600 ring-slate-400/40 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-600";

  return (
    <article className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
      <div>
        {/* Top Row: Type Badge & Fit Score Circle */}
        <div className="mb-3 flex items-start justify-between gap-3">
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${TYPE_BADGE_STYLES[opp.type]}`}
          >
            {opp.type}
          </span>
          <div
            title={`Fit score: ${opp.fit_score}/10`}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ring-2 ${scoreRingStyle}`}
          >
            {opp.fit_score}
          </div>
        </div>

        {/* Title & Organization */}
        <h3 className="text-base font-semibold leading-snug text-slate-900 dark:text-slate-100">
          {opp.title}
        </h3>
        <p className="mt-0.5 text-sm font-medium text-slate-600 dark:text-slate-400">
          {opp.organization}
        </p>

        {/* Metadata */}
        <div className="mt-3 space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>
              {opp.mode}
              {opp.location ? ` · ${opp.location}` : ""}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <Calendar
              className={`h-3.5 w-3.5 shrink-0 ${
                isClosingSoon
                  ? "text-red-500"
                  : opp.deadline_iso
                    ? "text-slate-400"
                    : "text-slate-400"
              }`}
            />
            {opp.deadline_iso ? (
              <span
                className={
                  isClosingSoon
                    ? "font-semibold text-red-600 dark:text-red-400"
                    : "text-slate-700 dark:text-slate-300"
                }
              >
                {opp.deadline_text} ({opp.deadline_iso})
                {isClosingSoon
                  ? daysLeft === 0
                    ? " · Closes today!"
                    : ` · ${daysLeft}d left`
                  : ""}
              </span>
            ) : (
              <span className="text-slate-500 dark:text-slate-400">
                Deadline not listed - check link
              </span>
            )}
          </div>

          {opp.stipend_or_prize && (
            <div className="flex items-center gap-1.5">
              <Award className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {opp.stipend_or_prize}
              </span>
            </div>
          )}

          <div className="flex items-start gap-1.5">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>{opp.eligibility}</span>
          </div>
        </div>

        {/* Why it fits */}
        <p className="mt-3 rounded-xl bg-slate-50 p-2.5 text-xs italic leading-relaxed text-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
          {opp.why_it_fits}
        </p>

        {/* Keyword matches */}
        {opp.keyword_matches.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {opp.keyword_matches.slice(0, 5).map((kw) => (
              <span
                key={kw}
                className="rounded-md bg-indigo-50/80 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300"
              >
                {kw}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
        <span className="truncate text-xs text-slate-500 dark:text-slate-400">
          via {opp.source_name}
        </span>
        <a
          href={opp.link}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600"
        >
          Apply / View
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
    </article>
  );
}
