import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

// Single source of truth for the Lead pipeline. Previously LeadDetail.jsx and
// LeadList.jsx each hardcoded their own overlapping stage lists that drifted
// out of sync with each other.
export const LEAD_STAGES = [
  "New Lead",
  "Contact Attempted",
  "Contacted",
  "Appointment Scheduled",
  "Site Visit Complete",
  "Design Appointment Scheduled",
  "In Design",
  "Estimate In Progress",
  "Quote Delivered/Price Locked",
  "In Financing",
  "Negotiating/Revising Scope",
  "Contract Signed/Deposit Collected (Won)",
  "Lost/No Decision",
];

// A lead becomes a Prospect the moment it reaches this stage or later.
export const PROSPECT_THRESHOLD_STAGE = "In Design";

// Reaching this stage wins the deal — leadConversion.js pushes it into the
// Pipeline board (Deal entity) as a Closed Won deal.
export const WON_STATUS = "Contract Signed/Deposit Collected (Won)";

export const DEAD_LEAD_STATUSES = ["Lost/No Decision"];

// Saved stages from pipeline_stages, falling back to LEAD_STAGES when the
// table isn't there yet (migration 065) or the tenant has none. The seeded
// labels match LEAD_STAGES, so nothing moves until someone edits them.
const STAGE_COLORS = [
  { color: "bg-slate-400", headerBg: "bg-slate-50", dropBg: "bg-slate-100" },
  { color: "bg-amber-400", headerBg: "bg-amber-50", dropBg: "bg-amber-100" },
  { color: "bg-blue-400", headerBg: "bg-blue-50", dropBg: "bg-blue-100" },
  { color: "bg-purple-400", headerBg: "bg-purple-50", dropBg: "bg-purple-100" },
  { color: "bg-violet-400", headerBg: "bg-violet-50", dropBg: "bg-violet-100" },
  { color: "bg-fuchsia-400", headerBg: "bg-fuchsia-50", dropBg: "bg-fuchsia-100" },
  { color: "bg-indigo-400", headerBg: "bg-indigo-50", dropBg: "bg-indigo-100" },
  { color: "bg-cyan-400", headerBg: "bg-cyan-50", dropBg: "bg-cyan-100" },
  { color: "bg-teal-400", headerBg: "bg-teal-50", dropBg: "bg-teal-100" },
  { color: "bg-yellow-400", headerBg: "bg-yellow-50", dropBg: "bg-yellow-100" },
  { color: "bg-emerald-400", headerBg: "bg-emerald-50", dropBg: "bg-emerald-100" },
  { color: "bg-rose-400", headerBg: "bg-rose-50", dropBg: "bg-rose-100" },
];

// The board columns are the workspace's saved pipeline stages (Settings),
// falling back to the built-in list when none are saved yet.
export function columnsForStages(stages) {
  const list = stages?.length ? stages : LEAD_STAGES;
  return list.map((label, index) => ({
    key: `stage_${index}`,
    label,
    match: [label],
    defaultStatus: label,
    ...STAGE_COLORS[index % STAGE_COLORS.length],
  }));
}

export function usePipelineStages() {
  const [stages, setStages] = useState(LEAD_STAGES);
  useEffect(() => {
    let cancelled = false;
    supabase
      .from("pipeline_stages")
      .select("label, sort_order, is_active")
      .eq("pipeline_key", "leads")
      .eq("is_active", true)
      .order("sort_order")
      .then(({ data, error }) => {
        if (cancelled || error || !data?.length) return;
        setStages(data.map((row) => row.label));
      });
    return () => { cancelled = true; };
  }, []);
  return stages;
}

// Fixed reason codes captured when a lead is marked Lost/No Decision, so the
// archived pipeline can be filtered and reported on by why deals were lost.
export const LOST_REASON_CODES = [
  "Price too high",
  "Went with a competitor",
  "Chose to DIY",
  "Timing not right",
  "Unresponsive / went dark",
  "Budget mismatch",
  "Outside service area",
  "Project cancelled",
  "Other",
];
