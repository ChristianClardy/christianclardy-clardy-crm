import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { distributionSection, operationsVariant, showOperationsNav } from "./access.js";

const TURF = { id: "turf-company", name: "Turf'n Texas" };
const POOLS = { id: "pools-company", name: "Principle Outdoor Living" };

test("Operations is hidden on All companies and on a company that has it off", () => {
  assert.equal(showOperationsNav({ companyId: "all", companyName: TURF.name, enabled: true, columnsReady: true, turfModulesOn: true }), false);
  assert.equal(showOperationsNav({ companyId: "none", companyName: POOLS.name, enabled: false, columnsReady: true, turfModulesOn: true }), false);
  assert.equal(showOperationsNav({ companyId: POOLS.id, companyName: POOLS.name, enabled: false, columnsReady: true, turfModulesOn: true }), false);
  assert.equal(showOperationsNav({ companyId: POOLS.id, companyName: POOLS.name, enabled: true, columnsReady: true, turfModulesOn: false }), true);
});

test("the turf company shows Operations only for that company, before the column exists", () => {
  assert.equal(showOperationsNav({ companyId: TURF.id, companyName: TURF.name, enabled: false, columnsReady: false, turfModulesOn: true }), true);
  assert.equal(showOperationsNav({ companyId: POOLS.id, companyName: POOLS.name, enabled: false, columnsReady: false, turfModulesOn: true }), false);
  assert.equal(showOperationsNav({ companyId: TURF.id, companyName: TURF.name, enabled: false, columnsReady: true, turfModulesOn: true }), false);
  assert.equal(showOperationsNav({ companyId: TURF.id, companyName: TURF.name, enabled: true, columnsReady: true, turfModulesOn: true }), true);
  assert.equal(showOperationsNav({ companyId: "other", companyName: "Turf N Texas", enabled: false, columnsReady: false, turfModulesOn: true }), true);
});

test("distribution data stays on turf tables for the turf company", () => {
  assert.equal(operationsVariant(TURF), "turf");
  assert.equal(operationsVariant(POOLS), "generic");
  assert.equal(distributionSection({ company: TURF, operationsDistribution: false, distributionModule: true }), true);
  assert.equal(distributionSection({ company: POOLS, operationsDistribution: false, distributionModule: true }), false);
  assert.equal(distributionSection({ company: POOLS, operationsDistribution: true, distributionModule: false }), true);
});

test("operations migration does not move turf rows or send messages", () => {
  const sql = readFileSync("supabase/migrations/067_company_operations.sql", "utf8");
  assert.match(sql, /NOT APPLIED/);
  assert.match(sql, /operations_enabled/);
  assert.match(sql, /distribution_orders/);
  assert.match(sql, /053ff852-852b-4709-8b3b-3fb27c43c0ab/);
  assert.doesNotMatch(sql, /INSERT INTO turf_/i);
  assert.doesNotMatch(sql, /UPDATE turf_/i);
  assert.doesNotMatch(sql, /DELETE FROM turf_/i);
  assert.doesNotMatch(sql, /resend|twilio|enroll_in_sequence/i);
  assert.doesNotMatch(sql, /INSERT INTO leads|INSERT INTO projects/i);
});
