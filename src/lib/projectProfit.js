// One profit figure for every money screen (Project Detail, status Reports,
// Job Cost, Finance, WIP, AP/Cashflow, and the printable project overview).
//
//   sold price = contract value + approved change-order sell
//   cost       = linked estimate line-item cost + approved change-order cost
//                (only when a cost is actually stored on the change order)
//   profit     = sold price − cost
//   margin %   = profit / sold price
//
// A projected_profit_override, when set, replaces that profit and is labeled
// a manual override. The flat builder fee is part of the contract, not profit.
// A job with no estimate and no override is "No estimate" — never a default
// percent of the contract. Draft, sent, declined, void, and pending change
// orders are ignored.

const ACCEPTED_ESTIMATE = new Set(["accepted", "approved"]);

function moneyNum(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function roundMoney(value) {
  return Math.round(moneyNum(value) * 100) / 100;
}

// Blank means "not stored". Zero is a real number.
function presentNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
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

// Quantity × cost per unit, the estimate screen's cost total. Not the sell
// price (estimates.total).
export function estimateLineCost(estimate) {
  const items = Array.isArray(estimate?.line_items) ? estimate.line_items : [];
  const raw = items.reduce((sum, item) => sum + moneyNum(item?.quantity) * moneyNum(item?.cost_per_unit), 0);
  return roundMoney(raw);
}

function byNewest(a, b) {
  return String(b?.updated_at || b?.created_at || "").localeCompare(String(a?.updated_at || a?.created_at || ""));
}

// One estimate for the job. An accepted (or approved) estimate wins. If none
// is accepted, the newest candidate is used.
export function pickProjectEstimate(estimates) {
  const list = (estimates || []).filter(Boolean);
  if (!list.length) return null;
  const accepted = list.filter((e) => ACCEPTED_ESTIMATE.has(String(e.status || "").toLowerCase()));
  const pool = accepted.length ? accepted : list;
  return [...pool].sort(byNewest)[0];
}

function indexEstimates(estimates) {
  const byId = new Map();
  const byProject = new Map();
  for (const estimate of estimates || []) {
    if (!estimate?.id) continue;
    byId.set(estimate.id, estimate);
    if (!estimate.project_id) continue;
    const list = byProject.get(estimate.project_id) || [];
    list.push(estimate);
    byProject.set(estimate.project_id, list);
  }
  return { byId, byProject };
}

// Linked estimates win. With nothing linked, estimates filed on this project
// are the candidates. `estimates` may be a list or the index above.
export function estimateForProject(project, estimates) {
  const index = estimates?.byId ? estimates : indexEstimates(estimates);
  const linked = linkedEstimateIds(project).map((id) => index.byId.get(id)).filter(Boolean);
  const pool = linked.length ? linked : (index.byProject.get(project?.id) || []);
  return pickProjectEstimate(pool);
}

export function isApprovedChangeOrder(co, projectId) {
  if (String(co?.status || "").trim().toLowerCase() !== "approved") return false;
  if (!co?.project_id) return false;
  if (projectId && co.project_id !== projectId) return false;
  return true;
}

export function changeOrderSell(co) {
  return moneyNum(co?.amount);
}

// Today's change orders store a sell amount only. A cost counts when the
// change order, or one of its lines, actually has one. Line costs win over a
// header cost so the two are not added together.
export function changeOrderCost(co) {
  const items = Array.isArray(co?.line_items) ? co.line_items : [];
  let lineSum = 0;
  let lineTracked = false;
  for (const item of items) {
    const cost = presentNumber(item?.cost);
    const costAmount = presentNumber(item?.cost_amount);
    const perUnit = presentNumber(item?.cost_per_unit);
    if (cost !== null) {
      lineTracked = true;
      lineSum += cost;
    } else if (costAmount !== null) {
      lineTracked = true;
      lineSum += costAmount;
    } else if (perUnit !== null) {
      lineTracked = true;
      lineSum += moneyNum(item?.quantity) * perUnit;
    }
  }
  if (lineTracked) return roundMoney(lineSum);
  for (const key of ["cost", "cost_amount", "estimated_cost"]) {
    const n = presentNumber(co?.[key]);
    if (n !== null) return roundMoney(n);
  }
  return 0;
}

// { [projectId]: { sell, cost } } for approved change orders only.
export function approvedChangeOrderFigures(changeOrders) {
  const totals = {};
  for (const co of changeOrders || []) {
    if (!isApprovedChangeOrder(co)) continue;
    const row = totals[co.project_id] || { sell: 0, cost: 0 };
    row.sell = roundMoney(row.sell + changeOrderSell(co));
    row.cost = roundMoney(row.cost + changeOrderCost(co));
    totals[co.project_id] = row;
  }
  return totals;
}

// Sell totals only. The revised-contract display uses this.
export function approvedChangeOrderTotals(changeOrders) {
  const totals = {};
  for (const [id, row] of Object.entries(approvedChangeOrderFigures(changeOrders))) totals[id] = row.sell;
  return totals;
}

// Attach the inputs projectProfit reads, for a list of jobs.
export function withProfitInputs(projects, changeOrders, estimates) {
  const figures = approvedChangeOrderFigures(changeOrders);
  const index = indexEstimates(estimates);
  return (projects || []).map((project) => {
    const estimate = estimateForProject(project, index);
    const co = figures[project.id] || { sell: 0, cost: 0 };
    return {
      ...project,
      approved_change_orders_total: co.sell,
      approved_change_orders_cost: co.cost,
      has_estimate: !!estimate,
      estimate_cost: estimate ? estimateLineCost(estimate) : null,
    };
  });
}

function overrideAmount(project) {
  const raw = project?.projected_profit_override;
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

// projectProfit({ project, estimate, changeOrders })
// or, after withProfitInputs, projectProfit({ project }).
//
// Pass `estimate: null` when the lookup finished and found nothing.
// Omit `estimate` to read has_estimate / estimate_cost already on the project.
export function projectProfit({ project, estimate, changeOrders, estimateCost } = {}) {
  let sell = 0;
  let coCost = 0;
  if (Array.isArray(changeOrders)) {
    for (const co of changeOrders) {
      if (!isApprovedChangeOrder(co, project?.id)) continue;
      sell = roundMoney(sell + changeOrderSell(co));
      coCost = roundMoney(coCost + changeOrderCost(co));
    }
  } else {
    sell = roundMoney(project?.approved_change_orders_total);
    coCost = roundMoney(project?.approved_change_orders_cost);
  }

  const sold = roundMoney(moneyNum(project?.contract_value) + sell);

  let hasEstimate = false;
  let estCost = 0;
  if (estimate !== undefined) {
    hasEstimate = !!estimate;
    estCost = estimate ? estimateLineCost(estimate) : 0;
  } else if (estimateCost !== undefined) {
    hasEstimate = estimateCost !== null;
    estCost = moneyNum(estimateCost);
  } else if (project?.has_estimate) {
    hasEstimate = true;
    estCost = moneyNum(project.estimate_cost);
  } else if (project?.estimate_cost != null && project.estimate_cost !== "" && project?.has_estimate !== false) {
    hasEstimate = true;
    estCost = moneyNum(project.estimate_cost);
  }

  const cost = hasEstimate ? roundMoney(estCost + coCost) : null;
  const override = overrideAmount(project);
  const marginOf = (amount) => (sold > 0 ? (amount / sold) * 100 : null);

  if (override !== null) {
    return {
      amount: roundMoney(override),
      margin: marginOf(override),
      basis: "override",
      sold,
      estimateCost: hasEstimate ? roundMoney(estCost) : null,
      changeOrderSell: sell,
      changeOrderCost: coCost,
      cost,
    };
  }

  if (!hasEstimate) {
    return {
      amount: null,
      margin: null,
      basis: "no_estimate",
      sold,
      estimateCost: null,
      changeOrderSell: sell,
      changeOrderCost: coCost,
      cost: null,
    };
  }

  const amount = roundMoney(sold - cost);
  return {
    amount,
    margin: marginOf(amount),
    basis: "estimate",
    sold,
    estimateCost: roundMoney(estCost),
    changeOrderSell: sell,
    changeOrderCost: coCost,
    cost,
  };
}

export const PROFIT_BASIS_LABEL = {
  override: "Manual override",
  estimate: "Sold price − estimate cost",
  no_estimate: "No estimate",
};

// Billed (the field Job Cost calls collected) minus costs to date.
// This is cash so far. It is not margin.
export function actualSoFar(project) {
  return roundMoney(moneyNum(project?.billed_to_date) - moneyNum(project?.costs_to_date));
}

export function formatProfitMoney(n) {
  if (n == null || !Number.isFinite(Number(n))) return null;
  const v = Number(n);
  const cents = Math.round(Math.abs(v) * 100) % 100 !== 0;
  const text = Math.abs(v).toLocaleString("en-US", {
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `${v < 0 ? "-" : ""}$${text}`;
}

export function formatMarginPercent(margin) {
  if (margin == null || !Number.isFinite(Number(margin))) return null;
  return `${Number(margin).toFixed(2)}%`;
}

export function profitDisplay(result) {
  if (!result || result.amount == null || result.basis === "no_estimate") {
    return { missing: true, text: "No estimate", money: null, percent: null, note: "No estimate", basis: "no_estimate" };
  }
  const money = formatProfitMoney(result.amount);
  const percent = formatMarginPercent(result.margin);
  const note = PROFIT_BASIS_LABEL[result.basis] || PROFIT_BASIS_LABEL.estimate;
  return {
    missing: false,
    text: percent ? `${money} (${percent})` : money,
    money,
    percent,
    note,
    basis: result.basis,
  };
}

// Status-report financial lines. Actual so far is its own line.
export function grossMarginReportLine(profit) {
  const view = profitDisplay(profit);
  if (view.missing) return "No estimate";
  if (view.basis === "override") return `${view.text} — Manual override`;
  return view.text;
}

export function actualSoFarReportLine(project) {
  return `${formatProfitMoney(actualSoFar(project))} (billed to date − costs to date)`;
}

// Sum of known profits. Jobs with no estimate are counted, not treated as $0
// inside a percent, and not given a default margin.
export function sumProjectProfit(projects) {
  let amount = 0;
  let missing = 0;
  let counted = 0;
  for (const project of projects || []) {
    const profit = projectProfit({ project });
    if (profit.amount == null) {
      missing += 1;
      continue;
    }
    amount = roundMoney(amount + profit.amount);
    counted += 1;
  }
  return { amount, missing, counted };
}
