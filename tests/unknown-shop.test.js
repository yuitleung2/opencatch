// Exercise the cloud adapter without contacting the live Supabase project.
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function createCloud(shopRows) {
  const calls = [];
  const session = JSON.stringify({ user: { id: "admin" }, profile: { role: "admin" } });
  const context = {
    window: { OPEN_CATCH_SUPABASE: { url: "https://example.test", anonKey: "test-key" } },
    localStorage: { getItem: () => session, setItem() {}, removeItem() {} },
    fetch: async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        text: async () => JSON.stringify(url.includes("/shops?select=") ? shopRows : [])
      };
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "supabase-api.js"), "utf8"), context);
  return { cloud: context.window.OpenCatchCloud, calls };
}

test("unknown shop details remain unknown, while legacy counts retain their ranges", async () => {
  const { cloud } = createCloud([
    { id: "unknown", machine_count: null, machine_count_range: null, open_24_hours: null, electronic_payment: null },
    { id: "known", machine_count: 18, machine_count_range: null, open_24_hours: false, electronic_payment: true }
  ]);
  const { shops } = await cloud.loadPublicData();
  assert.equal(shops[0].machineCount, null);
  assert.equal(shops[0].machineCountRange, null);
  assert.equal(shops[0].open24Hours, null);
  assert.equal(shops[0].electronicPayment, null);
  assert.equal(shops[1].machineCountRange, "10-20");
  assert.equal(shops[1].open24Hours, false);
  assert.equal(shops[1].electronicPayment, true);
});

test("admin import preserves pending status, unknown fields, and source notes", async () => {
  const { cloud, calls } = createCloud([]);
  await cloud.importShops([
    { id: "uncertain", name: "Shop", address: "Address", machineCount: null, open24Hours: null, electronicPayment: null, status: "pending", sourceNotes: "Needs verification" },
    { id: "old", name: "Legacy", address: "Address", machineCount: 6, open24Hours: true, electronicPayment: false }
  ]);
  const rows = JSON.parse(calls[0].options.body);
  assert.equal(rows[0].machine_count, null);
  assert.equal(rows[0].machine_count_range, null);
  assert.equal(rows[0].open_24_hours, null);
  assert.equal(rows[0].electronic_payment, null);
  assert.equal(rows[0].status, "pending");
  assert.equal(rows[0].source_notes, "Needs verification");
  assert.equal(rows[1].machine_count_range, "5-10");
  assert.equal(rows[1].status, "approved");
});

test("unknown machine counts do not fall into the under-five range", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const helpers = source.slice(source.indexOf("function machineCountRangeFromCount"), source.indexOf("function machineTypesForShop"));
  const context = {
    machineCountRanges: [["under-5", "under5"], ["10-20", "10to20"]],
    t: (key) => key
  };
  vm.runInNewContext(helpers, context);
  assert.equal(context.machineCountRangeFromCount(null), null);
  assert.equal(context.machineCountRangeLabel({ machineCount: null }), "machineRange.unknown");
  assert.equal(context.machineCountRangeLabel({ machineCount: 18 }), "10to20");
});

test("shop JSON accepts explicitly unknown fields but rejects malformed values", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const parser = source.slice(source.indexOf("function parseJsonFile"), source.indexOf("function applyStoreData"));
  const context = { machineCountRanges: [["5-10", "5to10"]], t: (key) => key };
  vm.runInNewContext(parser, context);
  const shop = { id: "x", name: "Shop", address: "Address", machineCount: null, open24Hours: null, electronicPayment: null, status: "pending" };
  const parse = (value) => context.parseStoreData("shops", JSON.stringify({ shops: [value] }));
  assert.equal(parse(shop)[0].machineCount, null);
  assert.equal(parse(shop)[0].status, "pending");
  assert.throws(() => parse({ ...shop, machineCount: 0 }), /error.shopShape/);
  assert.throws(() => parse({ ...shop, electronicPayment: "unknown" }), /error.shopShape/);
});
