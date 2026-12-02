import type { Opportunity } from "@/lib/types";

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function infoRichnessScore(opp: Opportunity): number {
  let score = opp.fit_score * 2;
  if (opp.deadline_iso) score += 10;
  if (opp.stipend_or_prize) score += 5;
  if (opp.evidence.length > 10) score += 3;
  if (opp.link !== opp.source_url) score += 2;
  score += opp.keyword_matches.length;
  return score;
}

export interface ValidateResult {
  opportunities: Opportunity[];
  droppedExpiredCount: number;
}

export function validateAndRankOpportunities(
  items: Opportunity[],
  todayIso: string
): ValidateResult {
  let droppedExpiredCount = 0;

  // 1. Drop expired items (deadline_iso < todayIso)
  const active: Opportunity[] = [];
  for (const item of items) {
    if (item.deadline_iso && item.deadline_iso < todayIso) {
      droppedExpiredCount++;
      continue;
    }
    active.push(item);
  }

  // 2. Dedupe by normalized title + organization (keep the one with more info)
  const dedupedMap = new Map<string, Opportunity>();
  for (const item of active) {
    const key = `${normalizeText(item.title)}::${normalizeText(item.organization)}`;
    const existing = dedupedMap.get(key);
    if (!existing || infoRichnessScore(item) > infoRichnessScore(existing)) {
      dedupedMap.set(key, item);
    }
  }

  const deduped = Array.from(dedupedMap.values());

  // 3. Sort by fit_score desc, then nearest deadline_iso (null deadlines last)
  deduped.sort((a, b) => {
    if (b.fit_score !== a.fit_score) {
      return b.fit_score - a.fit_score;
    }
    if (a.deadline_iso && b.deadline_iso) {
      return a.deadline_iso.localeCompare(b.deadline_iso);
    }
    if (a.deadline_iso && !b.deadline_iso) return -1;
    if (!a.deadline_iso && b.deadline_iso) return 1;
    return 0;
  });

  return {
    opportunities: deduped.slice(0, 30),
    droppedExpiredCount,
  };
}
