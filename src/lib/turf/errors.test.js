import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describeLoadError } from "./errors.js";
import { isTurfBrand } from "./constants.js";

test("a missing invoice column is reported as that column, not as an unapplied migration", () => {
  const text = describeLoadError({
    code: "42703",
    message: "Could not find the 'invoice_company_name' column of 'company_profiles' in the schema cache",
  });
  assert.match(text, /invoice_company_name/);
  assert.match(text, /42703/);
  assert.doesNotMatch(text, /065|066|Neither file has been run/);
});

test("a missing turf table keeps the database message", () => {
  const text = describeLoadError({
    code: "PGRST205",
    message: "Could not find the table 'public.turf_orders' in the schema cache",
  });
  assert.match(text, /turf_orders/);
  assert.doesNotMatch(text, /has not been applied|Neither file/);
});

test("Turf'n Texas is recognized from the company name", () => {
  assert.equal(isTurfBrand({ name: "Turf'n Texas" }), true);
  assert.equal(isTurfBrand({ name: "Turf\u2019n Texas" }), true);
  assert.equal(isTurfBrand({ name: "Turf N Texas" }), true);
  assert.equal(isTurfBrand({ name: "Principle Outdoor Living" }), false);
});

test("the turf page does not ask for invoice_company_name or claim 065 and 066 were never run", () => {
  const page = readFileSync("src/pages/Turf.jsx", "utf8");
  const queries = readFileSync("src/lib/turf/queries.js", "utf8");
  assert.doesNotMatch(page, /invoice_company_name/);
  assert.doesNotMatch(page, /Neither file has been run/);
  assert.doesNotMatch(queries, /invoice_company_name/);
  assert.match(queries, /organization_id/);
});
