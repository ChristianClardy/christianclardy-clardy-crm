import test from "node:test";
import assert from "node:assert/strict";
import {
  actualSoFar,
  actualSoFarReportLine,
  changeOrderCost,
  estimateForProject,
  formatMarginPercent,
  grossMarginReportLine,
  pickProjectEstimate,
  profitDisplay,
  projectProfit,
  sumProjectProfit,
  withProfitInputs,
} from "./projectProfit.js";

const tyler = {
  id: "tyler",
  name: "Tyler Roskelley",
  contract_value: 270000,
  billed_to_date: 194000,
  costs_to_date: 59699.93,
  builder_fee: 27000,
};

const lezlee = {
  id: "lezlee",
  name: "Lezlee Burt",
  contract_value: 96350,
  builder_fee: 15000,
};

test("Tyler Roskelley margin is sold price minus estimate cost", () => {
  const profit = projectProfit({
    project: tyler,
    estimate: { id: "est-tyler", status: "accepted", line_items: [{ quantity: 1, cost_per_unit: 240400 }] },
    changeOrders: [
      { project_id: "tyler", status: "draft", amount: 5000 },
      { project_id: "tyler", status: "sent", amount: 8000 },
    ],
  });
  assert.equal(profit.amount, 29600);
  assert.equal(profit.basis, "estimate");
  assert.equal(profit.sold, 270000);
  assert.equal(profit.cost, 240400);
  assert.equal(formatMarginPercent(profit.margin), "10.96%");
  assert.equal(profitDisplay(profit).text, "$29,600 (10.96%)");
  assert.equal(profitDisplay(profit).note, "Sold price − estimate cost");
  assert.equal(actualSoFar(tyler), 134300.07);
  assert.equal(grossMarginReportLine(profit), "$29,600 (10.96%)");
  assert.equal(actualSoFarReportLine(tyler), "$134,300.07 (billed to date − costs to date)");
  assert.notEqual(profit.amount, actualSoFar(tyler));
  assert.notEqual(profit.amount, tyler.builder_fee);
});

test("Lezlee Burt margin is not 30 percent of the contract and not the builder fee", () => {
  const profit = projectProfit({
    project: lezlee,
    estimate: { id: "est-lezlee", status: "accepted", line_items: [{ quantity: 10, cost_per_unit: 6859.5 }] },
    changeOrders: [],
  });
  assert.equal(profit.cost, 68595);
  assert.equal(profit.amount, 27755);
  assert.equal(formatMarginPercent(profit.margin), "28.81%");
  assert.equal(profitDisplay(profit).text, "$27,755 (28.81%)");
  assert.notEqual(profit.amount, 28905);
  assert.notEqual(profit.amount, lezlee.builder_fee);
});

test("approved change orders add sell and, when stored, cost; drafts do not", () => {
  const profit = projectProfit({
    project: { id: "p", contract_value: 100000 },
    estimate: { line_items: [{ quantity: 1, cost_per_unit: 70000 }] },
    changeOrders: [
      { project_id: "p", status: "approved", amount: 10000, cost: 4000 },
      { project_id: "p", status: " Approved ", amount: 500, estimated_cost: 200 },
      { project_id: "p", status: "draft", amount: 99999, cost: 1 },
      { project_id: "p", status: "sent", amount: 4000 },
      { project_id: "p", status: "declined", amount: 4000 },
      { project_id: "p", status: "void", amount: 4000 },
      { project_id: "p", status: "pending", amount: 4000 },
      { project_id: "other", status: "approved", amount: 50000, cost: 1000 },
    ],
  });
  assert.equal(profit.sold, 110500);
  assert.equal(profit.cost, 74200);
  assert.equal(profit.amount, 36300);
  assert.equal(profit.changeOrderSell, 10500);
  assert.equal(profit.changeOrderCost, 4200);
});

test("change-order line cost is used when present and is not added to a header cost", () => {
  const co = {
    project_id: "p",
    status: "approved",
    amount: 10000,
    cost: 999,
    line_items: [
      { description: "spa", amount: 8000, cost: 2500 },
      { description: "light", amount: 2000, cost_per_unit: 50, quantity: 10 },
    ],
  };
  assert.equal(changeOrderCost(co), 3000);
  const profit = projectProfit({
    project: { id: "p", contract_value: 100000 },
    estimate: { line_items: [{ quantity: 1, cost_per_unit: 70000 }] },
    changeOrders: [co],
  });
  assert.equal(profit.sold, 110000);
  assert.equal(profit.cost, 73000);
  assert.equal(profit.amount, 37000);
});

test("a sell-only approved change order adds no cost", () => {
  const profit = projectProfit({
    project: { id: "p", contract_value: 100000 },
    estimate: { line_items: [{ quantity: 2, cost_per_unit: 35000 }] },
    changeOrders: [{ project_id: "p", status: "approved", amount: 10000, line_items: [{ description: "add", amount: 10000 }] }],
  });
  assert.equal(profit.changeOrderCost, 0);
  assert.equal(profit.sold, 110000);
  assert.equal(profit.cost, 70000);
  assert.equal(profit.amount, 40000);
});

test("no estimate is not a 30 percent guess", () => {
  const profit = projectProfit({
    project: { id: "p", contract_value: 270000, builder_fee: 27000 },
    estimate: null,
    changeOrders: [],
  });
  assert.equal(profit.amount, null);
  assert.equal(profit.margin, null);
  assert.equal(profit.basis, "no_estimate");
  assert.equal(profitDisplay(profit).text, "No estimate");
  assert.equal(grossMarginReportLine(profit), "No estimate");
});

test("a manual override replaces the estimate and is labeled, even with a builder fee", () => {
  const profit = projectProfit({
    project: { id: "lezlee", contract_value: 96350, projected_profit_override: 20000, builder_fee: 15000 },
    estimate: { line_items: [{ quantity: 1, cost_per_unit: 68595 }] },
    changeOrders: [],
  });
  assert.equal(profit.basis, "override");
  assert.equal(profit.amount, 20000);
  assert.equal(formatMarginPercent(profit.margin), "20.76%");
  assert.equal(profitDisplay(profit).note, "Manual override");
  assert.equal(grossMarginReportLine(profit), "$20,000 (20.76%) — Manual override");
});

test("an override still shows when the job has no estimate", () => {
  const profit = projectProfit({
    project: { id: "p", contract_value: 50000, projected_profit_override: 0 },
    estimate: null,
    changeOrders: [],
  });
  assert.equal(profit.basis, "override");
  assert.equal(profit.amount, 0);
  assert.equal(profitDisplay(profit).text, "$0 (0.00%)");
});

test("a zero-cost estimate is an estimate, so profit equals the sold price", () => {
  const profit = projectProfit({
    project: { id: "p", contract_value: 1000 },
    estimate: { status: "draft", line_items: [{ quantity: 1, cost_per_unit: 0 }] },
    changeOrders: [],
  });
  assert.equal(profit.basis, "estimate");
  assert.equal(profit.amount, 1000);
  assert.equal(formatMarginPercent(profit.margin), "100.00%");
});

test("an accepted estimate wins over a newer draft, and a linked estimate wins over another on the project", () => {
  const accepted = { id: "old", status: "accepted", updated_at: "2026-01-01T00:00:00Z", line_items: [{ quantity: 1, cost_per_unit: 10 }] };
  const newer = { id: "new", status: "draft", updated_at: "2026-06-01T00:00:00Z", line_items: [{ quantity: 1, cost_per_unit: 99 }] };
  assert.equal(pickProjectEstimate([newer, accepted]).id, "old");

  const project = { id: "p", linked_estimate_ids: ["linked"] };
  const chosen = estimateForProject(project, [
    { id: "other", project_id: "p", status: "accepted", line_items: [{ quantity: 1, cost_per_unit: 5 }] },
    { id: "linked", project_id: "p", status: "draft", updated_at: "2026-02-01T00:00:00Z", line_items: [{ quantity: 1, cost_per_unit: 240400 }] },
  ]);
  assert.equal(chosen.id, "linked");
});

test("withProfitInputs feeds the same numbers the per-job call returns", () => {
  const estimates = [
    { id: "est-tyler", project_id: "tyler", status: "accepted", updated_at: "2026-03-01", line_items: [{ quantity: 1, cost_per_unit: 240400 }] },
    { id: "est-lezlee", project_id: "lezlee", status: "approved", line_items: [{ quantity: 1, cost_per_unit: 68595 }] },
  ];
  const changeOrders = [
    { project_id: "tyler", status: "approved", amount: 0 },
    { project_id: "lezlee", status: "draft", amount: 20000 },
  ];
  const [tylerRow, lezleeRow, bareRow] = withProfitInputs([tyler, lezlee, { id: "bare", contract_value: 80000 }], changeOrders, estimates);
  assert.deepEqual(projectProfit({ project: tylerRow }), projectProfit({
    project: tyler,
    estimate: estimates[0],
    changeOrders,
  }));
  assert.equal(projectProfit({ project: lezleeRow }).amount, 27755);
  assert.equal(projectProfit({ project: bareRow }).basis, "no_estimate");
  const sum = sumProjectProfit([tylerRow, lezleeRow, bareRow]);
  assert.equal(sum.amount, 29600 + 27755);
  assert.equal(sum.counted, 2);
  assert.equal(sum.missing, 1);
});
