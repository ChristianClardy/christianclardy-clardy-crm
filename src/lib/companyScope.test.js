import test from "node:test";
import assert from "node:assert/strict";
import {
  linkedRecordCompanyId,
  notificationCompanyId,
  scopeFilter,
  visibleInCompanyScope,
} from "./companyScope.js";

const TURF = "company-turf";
const POL = "company-outdoor";

test("a chosen company hides the other company's rows", () => {
  const rows = [{ company_id: TURF }, { company_id: POL }, { company_id: null }];
  assert.deepEqual(scopeFilter(rows, TURF), [{ company_id: TURF }]);
  assert.equal(scopeFilter(rows, "all").length, 3);
});

test("notifications follow the record they point at", () => {
  const maps = { lead: { "lead-pol": POL, "lead-turf": TURF } };
  assert.equal(visibleInCompanyScope(notificationCompanyId({ entity_type: "lead", entity_id: "lead-pol" }, maps), TURF), false);
  assert.equal(visibleInCompanyScope(notificationCompanyId({ entity_type: "lead", entity_id: "lead-turf" }, maps), TURF), true);
  assert.equal(visibleInCompanyScope(notificationCompanyId({ entity_type: "lead", entity_id: "missing" }, maps), TURF), false);
  assert.equal(visibleInCompanyScope(notificationCompanyId({ entity_type: "lead", entity_id: "lead-pol" }, maps), "all"), true);
});

test("a personal to-do stays, a to-do tied to another company does not", () => {
  const lookup = { projects: {}, clients: { "client-pol": POL } };
  const personal = { title: "Call back" };
  const other = { linked_client_id: "client-pol" };
  assert.equal(visibleInCompanyScope(linkedRecordCompanyId(personal, lookup), TURF, "show"), true);
  assert.equal(visibleInCompanyScope(linkedRecordCompanyId(other, lookup), TURF, "show"), false);
  assert.equal(visibleInCompanyScope(linkedRecordCompanyId(other, lookup), POL, "show"), true);
  const unresolved = { linked_client_id: "missing" };
  assert.equal(visibleInCompanyScope(linkedRecordCompanyId(unresolved, lookup), TURF, "show"), false);
});
