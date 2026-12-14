import { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import {
  linkedEstimateIds,
  pickProjectEstimate,
  projectProfit,
} from "@/lib/projectProfit";

// Loads the one profit figure (src/lib/projectProfit.js) for a single job:
// sold price minus the linked estimate's cost, plus approved change orders.
export async function loadProjectProfit(project) {
  const ids = linkedEstimateIds(project);
  let estimates = [];
  if (ids.length) {
    estimates = (await Promise.all(ids.map((id) => base44.entities.Estimate.get(id).catch(() => null)))).filter(Boolean);
  }
  if (!estimates.length && project?.id) {
    estimates = await base44.entities.Estimate.filter({ project_id: project.id }).catch(() => []);
  }
  const changeOrders = project?.id
    ? await base44.entities.ChangeOrder.filter({ project_id: project.id }).catch(() => [])
    : [];
  return projectProfit({
    project,
    estimate: pickProjectEstimate(estimates),
    changeOrders,
  });
}

export function useProjectProfit(project) {
  const [state, setState] = useState({ loading: true, result: null, forId: null });
  const linked = linkedEstimateIds(project).join(",");
  useEffect(() => {
    let cancelled = false;
    setState((current) => ({
      loading: true,
      forId: project?.id || null,
      result: current.forId === project?.id ? current.result : null,
    }));
    loadProjectProfit(project)
      .then((result) => { if (!cancelled) setState({ loading: false, result, forId: project?.id || null }); })
      .catch(() => {
        if (!cancelled) setState({ loading: false, forId: project?.id || null, result: projectProfit({ project, estimate: null, changeOrders: [] }) });
      });
    return () => { cancelled = true; };
  }, [project?.id, project?.contract_value, project?.projected_profit_override, project?.updated_at, linked]);
  return { loading: state.loading, result: state.result };
}

// The AP and Cashflow cards already import this name.
export const useEstimatedProfit = useProjectProfit;
