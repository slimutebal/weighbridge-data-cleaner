// v1.3.2 — in-flight operation tracking used to gate user-confirmed
// application updates. Verifies the REAL operational entry points
// (runCleaning, List DT update/save/sync) register while in flight, that
// tracking is transparent (same results/errors), and that overlapping
// runs are reference-counted. Run with
//   node tests/operation-activity.test.mjs

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { repoRootPath } from "./helpers/repo-root.mjs";
import {
  trackOperation,
  getActiveOperations,
  isOperationInProgress,
  subscribeOperations,
  OPERATION,
} from "../js/core/operation-activity.js";

class MemoryStorage {
  constructor() {
    this.store = new Map();
  }
  getItem(key) {
    return this.store.has(key) ? this.store.get(key) : null;
  }
  setItem(key, value) {
    this.store.set(key, String(value));
  }
  removeItem(key) {
    this.store.delete(key);
  }
}
globalThis.localStorage = new MemoryStorage();

// Controllable fetch: local static files resolve immediately; the List DT
// endpoint (and, when gated, shift rules) wait until released.
const ENDPOINT = "https://example.invalid/list-dt";
const gates = new Map();
function gate(name) {
  let release;
  const promise = new Promise((resolve) => (release = resolve));
  gates.set(name, { promise, release });
}
const LOCAL = {
  "./config/app-config.json": "config/app-config.json",
  "./config/shift-rules.json": "config/shift-rules.json",
  "./data/default-list-dt.json": "data/default-list-dt.json",
};
globalThis.fetch = async (url, init) => {
  if (LOCAL[url]) {
    if (url === "./config/shift-rules.json" && gates.has("shift")) await gates.get("shift").promise;
    const text = await fs.readFile(path.join(repoRootPath, LOCAL[url]), "utf8");
    return { ok: true, status: 200, json: async () => JSON.parse(text) };
  }
  if (url === ENDPOINT) {
    if (gates.has("endpoint")) await gates.get("endpoint").promise;
    if (init && init.method === "POST") return { ok: true, status: 200, json: async () => ({ ok: true }) };
    return { ok: true, status: 200, json: async () => [{ dt_id: "SCM-HLG 958", contractor: "PT Test" }] };
  }
  throw new TypeError(`unexpected fetch ${url}`);
};

const listDt = await import("../js/core/list-dt-manager.js");
const { runCleaning } = await import("../js/core/cleaning-orchestrator.js");

const results = [];
function test(name, fn) {
  results.push({ name, fn });
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

test("trackOperation is transparent: same result, same error, cleared afterwards", async () => {
  const value = { a: 1 };
  assert.equal(await trackOperation(OPERATION.CLEANING, async () => value), value);
  const error = new Error("boom");
  await assert.rejects(trackOperation(OPERATION.LIST_DT_SYNC, async () => Promise.reject(error)), (e) => e === error);
  assert.deepEqual(getActiveOperations(), []);
  assert.equal(isOperationInProgress(), false);
});

test("overlapping operations of one kind are reference-counted (a stale run can't clear a newer one)", async () => {
  let releaseFirst;
  let releaseSecond;
  const first = trackOperation(OPERATION.CLEANING, () => new Promise((r) => (releaseFirst = r)));
  const second = trackOperation(OPERATION.CLEANING, () => new Promise((r) => (releaseSecond = r)));
  releaseFirst();
  await first;
  assert.deepEqual(getActiveOperations(), [OPERATION.CLEANING]);
  releaseSecond();
  await second;
  assert.deepEqual(getActiveOperations(), []);
});

test("subscribers are notified on start and finish", async () => {
  const seen = [];
  const unsubscribe = subscribeOperations((ops) => seen.push(ops));
  await trackOperation(OPERATION.LIST_DT_SAVE, async () => {});
  unsubscribe();
  assert.deepEqual(seen, [[OPERATION.LIST_DT_SAVE], []]);
});

test("runCleaning() registers 'cleaning' for its whole duration", async () => {
  gate("shift");
  const run = runCleaning([]);
  await flush();
  assert.ok(getActiveOperations().includes(OPERATION.CLEANING));
  gates.get("shift").release();
  gates.delete("shift");
  const result = await run;
  assert.deepEqual(result.groups, []);
  assert.deepEqual(getActiveOperations(), []);
});

test("Update List DT (refreshFromEndpointInBackground) registers 'listDtUpdate'", async () => {
  gate("endpoint");
  const pending = listDt.refreshFromEndpointInBackground(ENDPOINT);
  await flush();
  assert.deepEqual(getActiveOperations(), [OPERATION.LIST_DT_UPDATE]);
  gates.get("endpoint").release();
  gates.delete("endpoint");
  assert.deepEqual(await pending, { ok: true, recordCount: 1 });
  assert.deepEqual(getActiveOperations(), []);
});

test("Google Sheet sync (syncDtMappingsToGoogleSheet) registers 'listDtSync'", async () => {
  gate("endpoint");
  const pending = listDt.syncDtMappingsToGoogleSheet(ENDPOINT, [{ dt_id: "SCM-LIM 221", contractor: "PT B" }]);
  await flush();
  assert.deepEqual(getActiveOperations(), [OPERATION.LIST_DT_SYNC]);
  gates.get("endpoint").release();
  gates.delete("endpoint");
  const result = await pending;
  assert.equal(result.ok, true);
  assert.deepEqual(getActiveOperations(), []);
});

test("local DT mapping save (upsertLocalDtMappings) registers 'listDtSave' and still writes the cache", async () => {
  const pending = listDt.upsertLocalDtMappings([{ dtId: "SCM-LIM 221 DT", contractor: "PT B" }]);
  assert.deepEqual(getActiveOperations(), [OPERATION.LIST_DT_SAVE]);
  const saved = await pending;
  assert.deepEqual(saved, [{ dt_id: "SCM-LIM 221", contractor: "PT B" }]);
  assert.deepEqual(getActiveOperations(), []);
  const cache = JSON.parse(localStorage.getItem("weighbridge.listDt.cache.v1"));
  assert.ok(cache.records.some((r) => r.dt_id === "SCM-LIM 221" && r.contractor === "PT B"));
});

test("UI multi-step flows are wrapped too (DT correction save, List DT update/sync buttons)", async () => {
  const panel = await fs.readFile(path.join(repoRootPath, "js/ui/dt-correction-panel.js"), "utf8");
  assert.match(panel, /trackOperation\(OPERATION\.LIST_DT_SAVE, \(\) =>\s*handleSave\(/);
  const page = await fs.readFile(path.join(repoRootPath, "js/ui/list-dt-page.js"), "utf8");
  assert.match(page, /trackOperation\(OPERATION\.LIST_DT_UPDATE, runListDtUpdate\)/);
  assert.match(page, /trackOperation\(OPERATION\.LIST_DT_SYNC, runSyncPending\)/);
});

test("main.js feeds the update controller the real operation state", async () => {
  const main = await fs.readFile(path.join(repoRootPath, "js/main.js"), "utf8");
  assert.match(main, /import \{ getActiveOperations \} from "\.\/core\/operation-activity\.js";/);
  assert.match(main, /initAppUpdateController\(\{[\s\S]*getActiveOperations,[\s\S]*\}\);/);
});

let failed = 0;
for (const { name, fn } of results) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${name}`);
    console.error(error.stack || error.message || error);
  }
}

console.log(`\n${results.length - failed}/${results.length} tests passed`);
if (failed > 0) process.exit(1);
