import type { Category } from "@/config/sources";

export type OpportunityType =
  | "Internship"
  | "Hackathon"
  | "Competition"
  | "Scholarship"
  | "Fellowship"
  | "Open Source";

export type OpportunityMode =
  | "Online"
  | "In-person"
  | "Hybrid"
  | "Remote"
  | "Unknown";

export interface RadarInput {
  lookingFor: string;
  profile: string;
  categories?: Category[]; // empty or undefined = "All"
}

export interface UnderstoodIntent {
  categories: Category[];
  keywords: string[];
  skills: string[];
  level: "1st year" | "2nd year" | "3rd year" | "final year" | "graduate" | string;
  location_preference: string;
  search_queries: string[];
}

export interface Opportunity {
  id: string;
  title: string;
  organization: string;
  type: OpportunityType;
  mode: OpportunityMode;
  location: string;
  deadline_text: string;
  deadline_iso: string | null;
  eligibility: string;
  stipend_or_prize: string | null;
  link: string;
  evidence: string;
  keyword_matches: string[];
  fit_score: number;
  why_it_fits: string;
  source_name: string;
  source_url: string;
}

export type SourceStatus = "ok" | "thin" | "failed" | "unused";

export interface SourceReport {
  name: string;
  url: string;
  domain: string;
  category: Category;
  jsHeavy: boolean;
  status: SourceStatus;
  chars: number;
  opportunitiesCount: number;
}

export type PipelineStepId =
  | "understand"
  | "gather"
  | "fetch"
  | "extract"
  | "done";

export type RadarSSEEvent =
  | {
      type: "step";
      step: PipelineStepId;
      message: string;
    }
  | {
      type: "understood";
      data: UnderstoodIntent;
    }
  | {
      type: "reading";
      url: string;
      sourceName: string;
      status: "fetching" | "ok" | "thin" | "failed";
    }
  | {
      type: "result";
      opportunities: Opportunity[];
      sources: SourceReport[];
      stats: {
        searchResultsCount: number;
        triagedUrlsCount: number;
        pagesFetched: number;
        extractedRawCount: number;
        droppedExpiredCount: number;
        finalCount: number;
      };
    }
  | {
      type: "error";
      message: string;
      code?: number;
    };
