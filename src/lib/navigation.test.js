import test from "node:test";
import assert from "node:assert/strict";
import { EXTRA_NAV, LEGACY_REDIRECTS, PRIMARY_NAV, jobUsesSelections, navItemAllowed, pageAllowed, redirectFor } from "./navigation.js";

const allowAll = () => true;
const allowNone = () => false;

test("the day-to-day menu is the eight items", () => {
  assert.deepEqual(PRIMARY_NAV.map((item) => item.name), [
    "Home", "Leads", "Customers", "Estimates", "Jobs", "Money", "Messages", "Settings",
  ]);
});

test("a menu item shows only when the plan and the role allow it", () => {
  const leads = PRIMARY_NAV.find((item) => item.name === "Leads");
  const messages = PRIMARY_NAV.find((item) => item.name === "Messages");
  assert.equal(navItemAllowed(leads, { can: allowAll, moduleEnabled: () => true, modulesKnown: true }), true);
  assert.equal(navItemAllowed(leads, { can: allowNone, moduleEnabled: () => true, modulesKnown: true }), false);
  assert.equal(navItemAllowed(messages, { can: allowAll, moduleEnabled: (key) => key !== "messaging", modulesKnown: true }), false);
  assert.equal(navItemAllowed(messages, { can: allowNone, moduleEnabled: () => true, modulesKnown: true, permissionsLoading: true }), true);
  assert.equal(navItemAllowed(messages, { can: allowAll, moduleEnabled: () => false, modulesKnown: false }), true);
});

test("portals are not in the default menu", () => {
  assert.equal(PRIMARY_NAV.some((item) => item.page === "Builder"), false);
  assert.equal(EXTRA_NAV.some((item) => item.page === "Builder"), true);
  const portal = EXTRA_NAV.find((item) => item.page === "Builder");
  assert.equal(navItemAllowed(portal, { can: allowAll, moduleEnabled: (key) => key === "builder", modulesKnown: true }), true);
  assert.equal(navItemAllowed(portal, { can: allowAll, moduleEnabled: () => false, modulesKnown: true }), false);
});

test("old routes redirect and do not point at a deleted record", () => {
  assert.equal(redirectFor("/Pipeline"), "/CRM");
  assert.equal(redirectFor("/salesdashboard"), "/CRM?tab=sales");
  assert.equal(redirectFor("/FinanceDashboard"), "/Payments?tab=jobcost");
  assert.equal(redirectFor("/MaterialLibrary"), "/Estimates?tab=pricebook");
  assert.equal(redirectFor("/Municipalities"), "/Settings?tab=municipalities");
  assert.equal(redirectFor("/Company"), "/Settings?tab=brands");
  assert.equal(redirectFor("/Projects"), null);
  assert.equal(Object.values(LEGACY_REDIRECTS).some((path) => path.includes("delete")), false);
});

test("page access uses the role and the plan together", () => {
  assert.equal(pageAllowed({ page: "CRM", can: allowAll, moduleEnabled: () => true, modulesKnown: true }), true);
  assert.equal(pageAllowed({ page: "CRM", can: allowNone, moduleEnabled: () => true, modulesKnown: true }), false);
  assert.equal(pageAllowed({ page: "Automations", can: allowAll, moduleEnabled: (key) => key !== "messaging", modulesKnown: true }), false);
});

test("selections stay on a pool job and on a job that already has them", () => {
  assert.equal(jobUsesSelections({ project_type: "Pool" }), true);
  assert.equal(jobUsesSelections({ project_type: "Pergola" }), false);
  assert.equal(jobUsesSelections({ project_type: "Pergola" }, true), true);
});
