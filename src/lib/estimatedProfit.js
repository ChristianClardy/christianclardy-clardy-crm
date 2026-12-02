import { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";

// Estimated profit on a project's AP and Cashflow tabs.
// Sold is the contract value the project page already shows. It is not
// increased by change orders here — an approved change order only counts
// if it was already written into contract_value.
// Estimate cost is the estimate's own line-item cost (quantity × cost per
// unit), the same cost the estimate screen totals. It is not the sell price
// (estimates.total) and it does not include change orders.

const ACCEPTED = new Set(["accepted", "approved"]);

export function soldAmount(project) {
  return Number(project?.contract_value) || 0;
}

export function linkedEstimateIds(project) {
  const raw = project?.linked_estimate_ids;
  if (Array.isArray(raw)) return raw.filter(Boolean);
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function estimateLineCost(estimate) {
  const items = Array.isArray(estimate?.line_items) ? estimate.line_items : [];
  return items.reduce((sum, item) => {
    const qty = Number(item?.quantity) || 0;
    const cost = Number(item?.cost_per_unit) || 0;
    return sum + qty * cost;
  }, 0);
}

function byNewest(a, b) {
  return String(b?.updated_at || b?.created_at || "").localeCompare(String(a?.updated_at || a?.created_at || ""));
}

// One estimate for the job: a linked estimate with status accepted (or
// approved) wins. If none is accepted, the newest linked estimate is used.
// With nothing linked, the same rule applies to estimates whose project_id
// is this project.
export function pickProjectEstimate(estimates) {
  const list = (estimates || []).filter(Boolean);
  if (!list.length) return null;
  const accepted = list.filter((e) => ACCEPTED.has(String(e.status || "").toLowerCase()));
  const pool = accepted.length ? accepted : list;
  return [...pool].sort(byNewest)[0];
}

export function estimatedProfit({ sold, estimate }) {
  if (!estimate) {
    return { sold, estimate: null, estimateCost: null, profit: null };
  }
  const estimateCost = estimateLineCost(estimate);
  return {
    sold,
    estimate,
    estimateCost,
    profit: sold - estimateCost,
  };
}

export async function loadEstimatedProfit(project) {
  const sold = soldAmount(project);
  const ids = linkedEstimateIds(project);
  let estimates = [];
  if (ids.length) {
    estimates = (await Promise.all(ids.map((id) => base44.entities.Estimate.get(id).catch(() => null)))).filter(Boolean);
  }
  if (!estimates.length && project?.id) {
    estimates = await base44.entities.Estimate.filter({ project_id: project.id }).catch(() => []);
  }
  return estimatedProfit({ sold, estimate: pickProjectEstimate(estimates) });
}

export function useEstimatedProfit(project) {
  const [state, setState] = useState({ loading: true, result: null });
  const linked = linkedEstimateIds(project).join(",");
  useEffect(() => {
    let cancelled = false;
    setState({ loading: true, result: null });
    loadEstimatedProfit(project)
      .then((result) => { if (!cancelled) setState({ loading: false, result }); })
      .catch(() => { if (!cancelled) setState({ loading: false, result: estimatedProfit({ sold: soldAmount(project), estimate: null }) }); });
    return () => { cancelled = true; };
  }, [project?.id, project?.contract_value, linked]);
  return state;
}
