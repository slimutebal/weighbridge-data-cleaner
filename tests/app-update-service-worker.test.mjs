// v1.3.2 user-controlled update — BEHAVIORAL tests of the real
// service-worker.js, executed in node:vm with fake worker globals
// (tests/helpers/service-worker-sandbox.mjs). Run with
//   node tests/app-update-service-worker.test.mjs
//
// Covers: atomic precache / failed precache, HTTP-cache bypass, waiting
// worker version metadata, worker-level multiple-window guard, explicit
// confirmation requirement, duplicate activation requests, cache cleanup
// on natural vs confirmed activation, notification of racing windows, and
// same-origin/allowlist-only interception under a subdirectory scope.
// Revision isolation in depth (restart, several previous caches, crossing
// navigation, late activation) lives in
// tests/app-update-revision-isolation.test.mjs.

import assert from "node:assert/strict";
import {
  loadServiceWorker,
  createFakeCacheStorage,
  fakeWindowClient,
  swSource,
} from "./helpers/service-worker-sandbox.mjs";
import { extractAppShellUrls, extractConstString } from "./helpers/cache-revision.mjs";
import { UPDATE_MESSAGE } from "../js/core/app-update.js";

const SCOPE = "http://localhost:5500/wb/";
const PREFIX = extractConstString(swSource, "CACHE_PREFIX");
const SHELL = extractAppShellUrls(swSource);
const shellAbs = (rel) => new URL(rel, SCOPE).href;

function revisionSource(revision) {
  return swSource.replace(/const CACHE_REVISION = "[^"]*";/, `const CACHE_REVISION = "${revision}";`);
}

// Serves deterministic per-revision content; app-config.json carries the
// revision's own version so version metadata can be traced to a revision.
function deployment(label, version, { failUrl = null, requests = null } = {}) {
  return async (request) => {
    const url = typeof request === "string" ? request : request.url;
    if (requests) requests.push(request);
    if (failUrl && url === shellAbs(failUrl)) return new Response("missing", { status: 404 });
    if (url === shellAbs("./config/app-config.json")) {
      return new Response(JSON.stringify({ version }), { headers: { "Content-Type": "application/json" } });
    }
    return new Response(`${label}:${new URL(url).pathname}`);
  };
}

const results = [];
function test(name, fn) {
  results.push({ name, fn });
}

// ---------------------------------------------------------------------
// Install / precache
// ---------------------------------------------------------------------

test("install precaches every APP_SHELL_URL atomically, bypassing the HTTP cache, without skipWaiting", async () => {
  const requests = [];
  const sw = loadServiceWorker({ scope: SCOPE, fetchImpl: deployment("B", "1.3.2", { requests }) });
  await sw.install();
  const cacheName = `${PREFIX}${extractConstString(swSource, "CACHE_REVISION")}`;
  const stored = sw.caches.stores.get(cacheName);
  assert.ok(stored, "current revision cache must exist");
  assert.deepEqual([...stored.keys()].sort(), SHELL.map(shellAbs).sort(), "exactly the allowlist is stored");
  assert.equal(requests.length, SHELL.length);
  requests.forEach((request) => assert.equal(request.cache, "reload", `${request.url} must bypass HTTP cache`));
  assert.equal(sw.skipWaitingCalls.length, 0, "install must never call skipWaiting");
});

test("failed precache rejects install and leaves the previous revision cache and its offline serving intact", async () => {
  const caches = createFakeCacheStorage();
  const swA = loadServiceWorker({ scope: SCOPE, caches, source: revisionSource("revA"), fetchImpl: deployment("A", "1.3.2") });
  await swA.install();
  await swA.activate();

  const swB = loadServiceWorker({
    scope: SCOPE,
    caches,
    source: revisionSource("revB"),
    fetchImpl: deployment("B", "1.3.3", { failUrl: "./js/main.js" }),
  });
  await assert.rejects(swB.install(), /addAll failed/);
  assert.equal(caches.stores.get(`${PREFIX}revB`).size, 0, "no partial revision B shell may be stored");
  assert.equal(caches.stores.get(`${PREFIX}revA`).size, SHELL.length, "revision A cache untouched");
  assert.equal(swB.skipWaitingCalls.length, 0);

  // Revision A still answers offline (network now fails completely).
  caches.stores.fetchImpl = async () => {
    throw new TypeError("offline");
  };
  const nav = await swA.fetch({ url: "./", mode: "navigate", resultingClientId: "page-1" });
  assert.equal(nav.body, "A:/wb/index.html");
  const asset = await swA.fetch({ url: "./js/main.js", clientId: "page-1" });
  assert.equal(asset.body, "A:/wb/js/main.js");
});

// ---------------------------------------------------------------------
// Waiting-worker version metadata
// ---------------------------------------------------------------------

test("version info comes from the waiting worker's OWN precached app-config, not the network", async () => {
  const caches = createFakeCacheStorage();
  const swB = loadServiceWorker({ scope: SCOPE, caches, source: revisionSource("revB"), fetchImpl: deployment("B", "1.3.3") });
  await swB.install();
  // The live site moves on to another version; the waiting worker must
  // still report the version it actually precached.
  caches.stores.fetchImpl = deployment("C", "9.9.9");
  const reply = await swB.message({ type: UPDATE_MESSAGE.GET_VERSION_INFO }, fakeWindowClient("w1", `${SCOPE}index.html`));
  assert.equal(reply.ok, true);
  assert.equal(reply.version, "1.3.3");
  assert.equal(reply.cacheRevision, "revB");
  assert.equal(swB.skipWaitingCalls.length, 0, "a version query never activates");
});

test("version info reports null (not a guess) when the precached config has no usable version", async () => {
  const swB = loadServiceWorker({
    scope: SCOPE,
    source: revisionSource("revB"),
    fetchImpl: async (request) =>
      request.url.endsWith("app-config.json") ? new Response("{}") : new Response("B"),
  });
  await swB.install();
  const reply = await swB.message({ type: UPDATE_MESSAGE.GET_VERSION_INFO }, fakeWindowClient("w1", `${SCOPE}index.html`));
  assert.equal(reply.ok, true);
  assert.equal(reply.version, null);
});

// ---------------------------------------------------------------------
// Worker-level activation guard
// ---------------------------------------------------------------------

// Revision A is active and every in-scope window booted through A's
// navigation handling (so the worker has a revision record for it, as in a
// real browser); then revision B is installed and waiting.
async function installedB(windows, extra = {}) {
  const caches = extra.caches || createFakeCacheStorage();
  const clientsState = { windows };
  const swA = loadServiceWorker({ scope: SCOPE, caches, clientsState, source: revisionSource("revA"), fetchImpl: deployment("A", "1.3.2") });
  await swA.install();
  swA.setOwnState("activating");
  await swA.activate();
  swA.setOwnState("activated");
  for (const client of windows) {
    if (client.url.startsWith(SCOPE)) {
      await swA.fetch({ url: "./index.html", mode: "navigate", resultingClientId: client.id });
    }
  }
  const sw = loadServiceWorker({
    scope: SCOPE,
    caches,
    clientsState,
    source: revisionSource("revB"),
    fetchImpl: deployment("B", "1.3.3"),
    ...extra,
  });
  await sw.install();
  return sw;
}

test("CHECK_ACTIVATION (dry run) never activates and reports other open app windows", async () => {
  const requester = fakeWindowClient("w1", `${SCOPE}index.html`);
  const sw = await installedB([requester]);
  const alone = await sw.message({ type: UPDATE_MESSAGE.CHECK_ACTIVATION }, requester);
  assert.deepEqual({ ok: alone.ok, count: alone.otherWindowCount }, { ok: true, count: 0 });

  sw.clientsState.windows = [requester, fakeWindowClient("w2", `${SCOPE}index.html`)];
  const blocked = await sw.message({ type: UPDATE_MESSAGE.CHECK_ACTIVATION }, requester);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, "other-windows");
  assert.equal(blocked.otherWindowCount, 1);
  assert.equal(sw.skipWaitingCalls.length, 0);
});

test("ACTIVATE is refused at the worker when another app window is open, even if the UI skipped its own check", async () => {
  const requester = fakeWindowClient("w1", `${SCOPE}index.html`);
  const other = fakeWindowClient("w2", `${SCOPE}index.html?x=1`);
  const sw = await installedB([requester, other]);
  const reply = await sw.message({ type: UPDATE_MESSAGE.ACTIVATE, userConfirmed: true }, requester);
  assert.equal(reply.ok, false);
  assert.equal(reply.reason, "other-windows");
  assert.equal(reply.otherWindowCount, 1);
  assert.equal(sw.skipWaitingCalls.length, 0, "no activation while another window is open");
});

test("windows of OTHER apps on the same origin (outside this scope) do not block activation", async () => {
  const requester = fakeWindowClient("w1", `${SCOPE}index.html`);
  const foreign = fakeWindowClient("x9", "http://localhost:5500/other-app/index.html");
  const sw = await installedB([requester, foreign]);
  const reply = await sw.message({ type: UPDATE_MESSAGE.ACTIVATE, userConfirmed: true }, requester);
  assert.equal(reply.ok, true);
  assert.equal(sw.skipWaitingCalls.length, 1);
});

test("ACTIVATE without explicit userConfirmed:true is refused", async () => {
  const requester = fakeWindowClient("w1", `${SCOPE}index.html`);
  const sw = await installedB([requester]);
  for (const data of [
    { type: UPDATE_MESSAGE.ACTIVATE },
    { type: UPDATE_MESSAGE.ACTIVATE, userConfirmed: "true" },
    { type: UPDATE_MESSAGE.ACTIVATE, userConfirmed: 1 },
  ]) {
    const reply = await sw.message(data, requester);
    assert.equal(reply.ok, false);
    assert.equal(reply.reason, "not-confirmed");
  }
  assert.equal(sw.skipWaitingCalls.length, 0);
});

test("ACTIVATE from a missing, non-window, or out-of-scope source is refused", async () => {
  const sw = await installedB([]);
  const sources = [
    null,
    { id: "worker-1", type: "worker", url: `${SCOPE}x.js` },
    fakeWindowClient("w9", "http://localhost:5500/other-app/index.html"),
  ];
  for (const source of sources) {
    const reply = await sw.message({ type: UPDATE_MESSAGE.ACTIVATE, userConfirmed: true }, source);
    assert.equal(reply.reason, "invalid-requester");
  }
  assert.equal(sw.skipWaitingCalls.length, 0);
});

test("ACTIVATE is refused when the receiving worker is not the waiting one", async () => {
  const requester = fakeWindowClient("w1", `${SCOPE}index.html`);
  const sw = await installedB([requester]);
  sw.setOwnState("activated");
  const reply = await sw.message({ type: UPDATE_MESSAGE.ACTIVATE, userConfirmed: true }, requester);
  assert.equal(reply.reason, "not-waiting");
  assert.equal(sw.skipWaitingCalls.length, 0);
});

test("a confirmed sole-window request calls skipWaiting exactly once; duplicates never re-trigger it", async () => {
  const requester = fakeWindowClient("w1", `${SCOPE}index.html`);
  const sw = await installedB([requester]);
  const first = await sw.message({ type: UPDATE_MESSAGE.ACTIVATE, userConfirmed: true }, requester);
  assert.deepEqual({ ok: first.ok, activating: first.activating }, { ok: true, activating: true });
  const again = await sw.message({ type: UPDATE_MESSAGE.ACTIVATE, userConfirmed: true }, requester);
  assert.equal(again.ok, true);
  assert.equal(again.duplicate, true);
  const fromOther = await sw.message(
    { type: UPDATE_MESSAGE.ACTIVATE, userConfirmed: true },
    fakeWindowClient("w2", `${SCOPE}index.html`)
  );
  assert.equal(fromOther.ok, false);
  assert.equal(fromOther.reason, "already-activating");
  assert.equal(sw.skipWaitingCalls.length, 1);
});

test("unknown or malformed messages are ignored (no reply, no activation)", async () => {
  const requester = fakeWindowClient("w1", `${SCOPE}index.html`);
  const sw = await installedB([requester]);
  assert.equal(await sw.message("WB_UPDATE_ACTIVATE", requester), undefined);
  assert.equal(await sw.message(null, requester), undefined);
  assert.equal(await sw.message({ type: "SKIP_WAITING" }, requester), undefined);
  assert.equal(sw.skipWaitingCalls.length, 0);
});

// ---------------------------------------------------------------------
// Activation cleanup and racing-window notification
//
// v1.3.2 REVISE: the earlier in-memory pinning tests here were replaced.
// Revision isolation is now driven by persisted per-page revision records
// and is covered in depth (worker restart, several previous caches, empty
// failed-install caches, navigation crossing activation, late activation)
// by tests/app-update-revision-isolation.test.mjs.
// ---------------------------------------------------------------------

async function deployAThenInstallB(windows) {
  const caches = createFakeCacheStorage();
  caches.stores.set("some-other-app-cache", new Map([["x", "y"]]));
  const clientsState = { windows };
  const swA = loadServiceWorker({ scope: SCOPE, caches, clientsState, source: revisionSource("revA"), fetchImpl: deployment("A", "1.3.2") });
  await swA.install();
  swA.setOwnState("activating");
  await swA.activate();
  swA.setOwnState("activated");
  for (const client of windows) {
    await swA.fetch({ url: "./index.html", mode: "navigate", resultingClientId: client.id });
  }
  const swB = loadServiceWorker({ scope: SCOPE, caches, clientsState, source: revisionSource("revB"), fetchImpl: deployment("B", "1.3.3") });
  await swB.install();
  return { caches, swA, swB };
}

test("natural activation (no confirmed request, no open pages) deletes only old caches under this app's prefix", async () => {
  const { caches, swB } = await deployAThenInstallB([]);
  swB.setOwnState("activating");
  await swB.activate();
  const names = (await caches.keys()).filter((name) => !name.startsWith("weighbridge-cleaner-lifecycle"));
  assert.deepEqual(names.sort(), [`${PREFIX}revB`, "some-other-app-cache"].sort());
});

test("confirmed activation: racing window is told it runs a previous revision; the requester is not", async () => {
  const requester = fakeWindowClient("w1", `${SCOPE}index.html`);
  const racer = fakeWindowClient("w2", `${SCOPE}index.html`);
  const { swA, swB } = await deployAThenInstallB([requester]);
  const reply = await swB.message({ type: UPDATE_MESSAGE.ACTIVATE, userConfirmed: true }, requester);
  assert.equal(reply.ok, true);
  await swA.fetch({ url: "./index.html", mode: "navigate", resultingClientId: "w2" });
  swB.clientsState.windows = [requester, racer];
  swB.setOwnState("activating");
  await swB.activate();
  assert.equal(racer.messages.length, 1);
  assert.equal(racer.messages[0].type, UPDATE_MESSAGE.ACTIVATED_ELSEWHERE);
  assert.equal(requester.messages.length, 0, "the requester is not told it was updated elsewhere");
  for (const clientId of ["w1", "w2"]) {
    const result = await swB.fetch({ url: "./js/main.js", clientId });
    assert.equal(result.body, "A:/wb/js/main.js");
  }
  const nav = await swB.fetch({ url: "./index.html", mode: "navigate", resultingClientId: "w3" });
  assert.equal(nav.body, "B:/wb/index.html");
  assert.equal((await swB.fetch({ url: "./js/main.js", clientId: "w3" })).body, "B:/wb/js/main.js");
});

// Replaces the former "ambiguous previous revision (two old caches) pins
// nothing and cleans up" test, which asserted the unsafe deletion the
// Supervisor reproduced.
test("two previous caches (one an empty failed install) never cause deletion of the cache an open page uses", async () => {
  const requester = fakeWindowClient("w1", `${SCOPE}index.html`);
  const { caches, swB } = await deployAThenInstallB([requester]);
  caches.stores.set(`${PREFIX}revFailedInstall`, new Map());
  caches.stores.set(`${PREFIX}revOlder`, new Map([["x", "OLDER"]]));
  await swB.message({ type: UPDATE_MESSAGE.ACTIVATE, userConfirmed: true }, requester);
  swB.setOwnState("activating");
  await swB.activate();
  assert.ok(caches.stores.has(`${PREFIX}revA`), "the open page's revision cache must be kept");
  assert.equal((await swB.fetch({ url: "./js/main.js", clientId: "w1" })).body, "A:/wb/js/main.js");
  assert.ok(!caches.stores.has(`${PREFIX}revFailedInstall`), "unreferenced empty cache removed at activation");
  assert.ok(!caches.stores.has(`${PREFIX}revOlder`), "unreferenced old revision removed at activation");
  assert.ok(caches.stores.has("some-other-app-cache"));
});

// ---------------------------------------------------------------------
// Interception scope (unchanged policy, behavior-level)
// ---------------------------------------------------------------------

test("only same-origin GET navigations/allowlisted shell assets are intercepted (subdirectory scope)", async () => {
  const sw = await installedB([]);
  await sw.activate();
  const notIntercepted = [
    { url: "https://script.google.com/macros/s/abc/exec" },
    { url: "./js/main.js", method: "POST" },
    { url: "./samples/hync-sample.xlsx" },
    { url: "./tests/app-update-service-worker.test.mjs" },
    { url: "./uploaded-file.xlsx" },
    { url: "http://localhost:5500/js/main.js" }, // same origin, outside the /wb/ deployment path
  ];
  for (const request of notIntercepted) {
    const result = await sw.fetch(request);
    assert.equal(result.intercepted, false, `${request.method || "GET"} ${request.url} must not be intercepted`);
  }
  await sw.fetch({ url: "./index.html", mode: "navigate", resultingClientId: "p" });
  const shell = await sw.fetch({ url: "./js/main.js", clientId: "p" });
  assert.equal(shell.intercepted, true);
  assert.equal(shell.body, "B:/wb/js/main.js");
  const shellWrites = sw.caches.log.filter((entry) => entry.op === "addAll");
  assert.deepEqual(
    shellWrites.map((entry) => entry.cache).sort(),
    [`${PREFIX}revA`, `${PREFIX}revB`],
    "app-shell caches are only ever written by each revision's single install addAll"
  );
  const otherWrites = sw.caches.log.filter((entry) => entry.op === "put");
  assert.ok(otherWrites.every((entry) => entry.cache === "weighbridge-cleaner-lifecycle-v1"), "other writes are lifecycle metadata only");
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
