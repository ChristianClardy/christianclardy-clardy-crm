import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const FOUNDING = "2c9485d2-9b17-48d4-bea7-72770c1e9eb9";
const TURF = "053ff852-852b-4709-8b3b-3fb27c43c0ab";

function filesUnder(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name === "node_modules") continue;
      out.push(...filesUnder(path));
    } else if (/\.(js|jsx)$/.test(name) && !name.endsWith(".test.js")) {
      out.push(path);
    }
  }
  return out;
}

test("runtime code does not pin the founding org or the turf company", () => {
  const roots = ["src", "api", "preview"];
  const hits = [];
  for (const root of roots) {
    for (const file of filesUnder(root)) {
      const text = readFileSync(file, "utf8");
      if (text.includes(FOUNDING) || text.includes(TURF)) hits.push(file);
    }
  }
  assert.deepEqual(hits, []);
});

test("the client no longer asks whether isolation is switched on", () => {
  const client = readFileSync("src/api/base44Client.js", "utf8");
  assert.doesNotMatch(client, /tenantIsolationOn|tenant_isolation_enabled/);
  assert.match(client, /organization_id/);
  const catalog = readFileSync("src/lib/tenantCatalog.js", "utf8");
  assert.doesNotMatch(catalog, /FOUNDING_ORG_ID|tenantIsolationOn/);
});

test("the new migration requires a backup and does not default writes to one workspace", () => {
  const sql = readFileSync("supabase/migrations/068_always_scope_tenant.sql", "utf8");
  assert.match(sql, /NOT APPLIED/);
  assert.match(sql, /backup/i);
  assert.match(sql, /organization_id is required/);
  assert.doesNotMatch(sql, new RegExp(FOUNDING));
  assert.doesNotMatch(sql, new RegExp(TURF));
  assert.doesNotMatch(sql, /resend|twilio|stripe\./i);
  assert.doesNotMatch(sql, /INSERT INTO leads|INSERT INTO projects|INSERT INTO payments/i);
});
