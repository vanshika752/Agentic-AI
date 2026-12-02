"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Database } from "lucide-react";
import type { SourceReport, SourceStatus } from "@/lib/types";

const STATUS_DOT: Record<SourceStatus, string> = {
  ok: "bg-emerald-500",
  thin: "bg-amber-500",
  failed: "bg-red-500",
  unused: "bg-slate-300 dark:bg-slate-600",
};

const STATUS_LABEL: Record<SourceStatus, string> = {
  ok: "OK",
  thin: "Thin text",
  failed: "Failed",
  unused: "Not used",
};

export function SourcesPanel({ sources }: { sources: SourceReport[] }) {
  const [open, setOpen] = useState(false);

  if (sources.length === 0) return null;

  const okCount = sources.filter((s) => s.status === "ok").length;
  const usedCount = sources.filter((s) => s.status !== "unused").length;

  return (
    <section className="mt-8 rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-5 py-4 text-left"
      >
        <div className="flex items-center gap-2.5">
          <Database className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Sources ({sources.length})
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {okCount}/{usedCount} active sources returned rich content
          </span>
        </div>
        {open ? (
          <ChevronUp className="h-4 w-4 text-slate-400" />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-400" />
        )}
      </button>

      {open && (
        <div className="border-t border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="mb-3 flex flex-wrap gap-4 text-xs text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> OK (&ge;500 chars)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-500" /> Thin (&lt;500 chars)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-red-500" /> Failed
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-slate-300 dark:bg-slate-600" /> Not used for this search
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {sources.map((src) => (
              <a
                key={src.url}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5 text-xs transition hover:border-indigo-200 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-indigo-800"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    title={STATUS_LABEL[src.status]}
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[src.status]}`}
                  />
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-800 dark:text-slate-200">
                      {src.name}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {src.category}
                      {src.jsHeavy ? " · JS-heavy" : ""}
                    </p>
                  </div>
                </div>
                <span className="ml-2 shrink-0 rounded-md bg-white px-2 py-0.5 font-semibold text-slate-700 shadow-xs dark:bg-slate-900 dark:text-slate-300">
                  {src.opportunitiesCount}
                </span>
              </a>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
