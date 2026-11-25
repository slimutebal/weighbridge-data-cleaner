// v1.3.2 REVISE — revision-isolation regressions, run against the REAL
// service-worker.js in node:vm (tests/helpers/service-worker-sandbox.mjs).
//   node tests/app-update-revision-isolation.test.mjs
//
// Supervisor-reproduced failures this suite pins down:
//   1. Revision affinity lost on worker restart (restart = re-create the
//      worker runtime with the same Cache Storage/windows and WITHOUT
//      dispatching install/activate again).
//   2. Unsafe cache deletion when more than one previous cache exists
//      (including an EMPTY cache left by a failed install).
//   3. A navigation crossing activation (old index.html) receiving the new
//      revision's subresources.
// plus: late activation / requester staying on its old document, fail-closed
// behavior, deletion deferral while an install is pending, and minimal
// lifecycle metadata.

import assert from "node:assert/strict";
import {
  loadServiceWorker,
  createFakeCacheStorage,
  fakeWindowClient,
  createClock,
  swSource,
} from "./helpers/service-worker-sandbox.mjs";
import { extractConstString, extractAppShellUrls } from "./helpers/cache-revision.mjs";
import { repoRootPath } from "./helpers/repo-root.mjs";
import { UPDATE_MESSAGE } from "../js/core/app-update.js";

const SCOPE = "http://localhost:5500/wb/";
const PREFIX = extractConstString(swSource, "CACHE_PREFIX");
const shellAbs = (rel) => new URL(rel, SCOPE).href;
const cacheOf = (revision) => `${PREFIX}${revision}`;

function revisionSource(revision) {
  return swSource.replace(/const CACHE_REVISION = "[^"]*";/, `const CACHE_REVISION = "${revision}";`);
}

function deployment(label, version) {
  return async (request) => {
    const url = typeof request === "string" ? request : request.url;
    if (url === shellAbs("./config/app-config.json")) return new Response(JSON.stringify({ version }));
    return new Response(`${label}:${new URL(url).pathname}`);
  };
}

// One origin: shared Cache Storage, shared set of open windows, shared clock.
function origin() {
  return { caches: createFakeCacheStorage(), clientsState: { windows: [] }, clock: createClock() };
}

function worker(env, revision, label, version, ownState = "installed") {
  return loadServiceWorker({
    scope: SCOPE,
    caches: env.caches,
    clientsState: env.clientsState,
    clock: env.clock,
    source: revisionSource(revision),
    fetchImpl: deployment(label, version),
    ownState,
  });
}

// Install + (natural) activation of a revision.
async function deployActive(env, revision, label, version) {
  const sw = worker(env, revision, label, version);
  await sw.install();
  sw.setOwnState("activating");
  await sw.activate();
  sw.setOwnState("activated");
  return sw;
}

function openWindow(env, id) {
  const client = fakeWindowClient(id, `${SCOPE}index.html`);
  env.clientsState.windows.push(client);
  return client;
}

function closeWindow(env, id) {
  env.clientsState.windows = env.clientsState.windows.filter((client) => client.id !== id);
}

// A page load: the navigation is answered by the active worker, which
// creates client `id`.
async function boot(sw, env, id) {
  const nav = await sw.fetch({ url: "./index.html", mode: "navigate", resultingClientId: id });
  openWindow(env, id);
  return nav;
}

async function asset(sw, clientId, url = "./js/main.js") {
  return sw.fetch({ url, clientId });
}

// Confirmed Update Now from `requester`, then activation of the waiting
// worker. `racers` are windows that appear between the worker's check and
// activation.
async function confirmAndActivate(env, swWaiting, requester, racers = []) {
  const reply = await swWaiting.message({ type: UPDATE_MESSAGE.ACTIVATE, userConfirmed: true }, requester);
  assert.equal(reply.ok, true, `activation must be accepted: ${JSON.stringify(reply)}`);
  racers.forEach((id) => openWindow(env, id));
  swWaiting.setOwnState("activating");
  await swWaiting.activate();
  swWaiting.setOwnState("activated");
}

const results = [];
function test(name, fn) {
  results.push({ name, fn });
}

// ---------------------------------------------------------------------
// 1. Worker restart
// ---------------------------------------------------------------------

test("R1 worker restart: a pre-activation page keeps getting ITS revision (no install/activate re-fired)", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  await boot(swA, env, "w1");
  const swB = worker(env, "revB", "B", "1.3.3");
  await swB.install();
  await confirmAndActivate(env, swB, env.clientsState.windows[0]);

  assert.equal((await asset(swB, "w1")).body, "A:/wb/js/main.js", "before restart");

  // Worker terminated and restarted: same storage, same open window.
  const swB2 = worker(env, "revB", "B", "1.3.3", "activated");
  for (const url of ["./js/main.js", "./config/shift-rules.json", "./css/app.css", "./data/default-list-dt.json"]) {
    const result = await asset(swB2, "w1", url);
    assert.ok(result.body && result.body.startsWith("A:"), `after restart ${url} must stay on A, got ${result.body}`);
  }
  const config = await asset(swB2, "w1", "./config/app-config.json");
  assert.equal(JSON.parse(config.body).version, "1.3.2");
});

test("R2 after restart the old revision is not released while its page is open, and is released once it closes", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  await boot(swA, env, "w1");
  const swB = worker(env, "revB", "B", "1.3.3");
  await swB.install();
  await confirmAndActivate(env, swB, env.clientsState.windows[0]);

  const swB2 = worker(env, "revB", "B", "1.3.3", "activated");
  env.clock.now += 60 * 60 * 1000; // an hour later, page still open
  await boot(swB2, env, "w2"); // another page opens under B (triggers cleanup)
  await asset(swB2, "w2");
  assert.ok(env.caches.stores.has(cacheOf("revA")), "revision A cache must survive while w1 is open");
  assert.equal((await asset(swB2, "w1")).body, "A:/wb/js/main.js");

  closeWindow(env, "w1");
  const swB3 = worker(env, "revB", "B", "1.3.3", "activated");
  await boot(swB3, env, "w3");
  await asset(swB3, "w3");
  assert.ok(!env.caches.stores.has(cacheOf("revA")), "revision A cache released once no page needs it");
  assert.ok(env.caches.stores.has(cacheOf("revB")));
});

// ---------------------------------------------------------------------
// 2. Multiple previous caches, including an empty failed-install cache
// ---------------------------------------------------------------------

test("R3 several previous caches: each open page keeps its own revision; only unneeded caches are deleted", async () => {
  const env = origin();
  // Revision OLD served page w0; it is still open (pinned from an earlier
  // confirmed update whose requester never reloaded).
  const swOld = await deployActive(env, "revOld", "OLD", "1.3.1");
  await boot(swOld, env, "w0");
  const swA = worker(env, "revA", "A", "1.3.2");
  await swA.install();
  await confirmAndActivate(env, swA, env.clientsState.windows[0]); // requester w0 never reloads
  // A page booted under A.
  await boot(swA, env, "w1");
  // A failed install left an EMPTY revision cache behind.
  env.caches.stores.set(cacheOf("revFailed"), new Map());
  // Another populated, unreferenced old revision (no page uses it).
  env.caches.stores.set(cacheOf("revStale"), new Map([[shellAbs("./js/main.js"), "STALE:/wb/js/main.js"]]));

  const swB = worker(env, "revB", "B", "1.3.3");
  await swB.install();
  // w1 requests; w0 is open too, so the worker refuses...
  const refused = await swB.message({ type: UPDATE_MESSAGE.ACTIVATE, userConfirmed: true }, env.clientsState.windows[1]);
  assert.equal(refused.reason, "other-windows");
  // ...so model the race instead: only w1 visible at the check, w0 appears.
  const w0 = env.clientsState.windows[0];
  closeWindow(env, "w0");
  await confirmAndActivate(env, swB, env.clientsState.windows[0]);
  env.clientsState.windows.push(w0);
  // Activation is over; run normal traffic (cleanup opportunities) and a restart.
  const swB2 = worker(env, "revB", "B", "1.3.3", "activated");
  await asset(swB2, "w1");

  assert.equal((await asset(swB2, "w0")).body, "OLD:/wb/js/main.js", "w0 stays on OLD");
  assert.equal((await asset(swB2, "w1")).body, "A:/wb/js/main.js", "w1 stays on A");
  assert.ok(env.caches.stores.has(cacheOf("revOld")), "OLD retained while w0 open");
  assert.ok(env.caches.stores.has(cacheOf("revA")), "A retained while w1 open");
  assert.ok(!env.caches.stores.has(cacheOf("revFailed")), "empty failed-install cache removed");
  assert.ok(!env.caches.stores.has(cacheOf("revStale")), "unreferenced stale revision removed");
});

test("R4 an empty failed-install cache is never treated as a usable revision", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  await boot(swA, env, "w1");
  env.caches.stores.set(cacheOf("revFailed"), new Map());
  const swB = worker(env, "revB", "B", "1.3.3");
  await swB.install();
  await confirmAndActivate(env, swB, env.clientsState.windows[0]);
  assert.equal((await asset(swB, "w1")).body, "A:/wb/js/main.js");
  assert.ok(env.caches.stores.get(cacheOf("revA")).size > 0);
});

test("R5 unrelated caches and other apps' caches are never touched", async () => {
  const env = origin();
  env.caches.stores.set("some-other-app-cache", new Map([["x", "y"]]));
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  await boot(swA, env, "w1");
  const swB = worker(env, "revB", "B", "1.3.3");
  await swB.install();
  await confirmAndActivate(env, swB, env.clientsState.windows[0]);
  closeWindow(env, "w1");
  await boot(swB, env, "w2");
  await asset(swB, "w2");
  assert.ok(env.caches.stores.has("some-other-app-cache"));
});

// ---------------------------------------------------------------------
// 3. Navigation crossing activation
// ---------------------------------------------------------------------

test("R6 a navigation answered by A that crosses B's activation gets only A subresources", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  await boot(swA, env, "w1");
  const swB = worker(env, "revB", "B", "1.3.3");
  await swB.install();

  // Hold A's handling of the crossing navigation until B has activated.
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  let navStarted = false;
  env.caches.stores.putHook = async (_cacheName, url) => {
    if (!url.endsWith("/w2")) return; // only the crossing page's own record write
    navStarted = true;
    await gate;
  };
  const crossing = swA.fetch({ url: "./index.html", mode: "navigate", resultingClientId: "w2" });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await confirmAndActivate(env, swB, env.clientsState.windows[0]); // w2 not yet a visible client
  release();
  env.caches.stores.putHook = null;
  const nav = await crossing;
  assert.equal(nav.body, "A:/wb/index.html");
  openWindow(env, "w2");
  void navStarted;

  // w2's subresources now go to B (the active worker) — they must be A.
  for (const url of ["./js/main.js", "./css/app.css", "./config/app-config.json"]) {
    const result = await asset(swB, "w2", url);
    assert.ok(result.body && !result.body.startsWith("B:") && !result.body.includes("1.3.3"), `w2 ${url}: ${result.body}`);
  }
  // Also after a restart, and after the requester has reloaded into B.
  closeWindow(env, "w1");
  const swB2 = worker(env, "revB", "B", "1.3.3", "activated");
  await boot(swB2, env, "w1-reloaded");
  assert.equal((await asset(swB2, "w1-reloaded")).body, "B:/wb/js/main.js");
  assert.equal((await asset(swB2, "w2")).body, "A:/wb/js/main.js");
  assert.ok(env.caches.stores.has(cacheOf("revA")));
});

test("R7 a crossing page not yet visible as a client keeps its revision within the grace period", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  await boot(swA, env, "w1");
  const swB = worker(env, "revB", "B", "1.3.3");
  await swB.install();
  await confirmAndActivate(env, swB, env.clientsState.windows[0]);
  // A's last navigation (w2) was recorded, but the document is not a
  // visible client yet; the requester reloads away meanwhile.
  await swA.fetch({ url: "./index.html", mode: "navigate", resultingClientId: "w2" });
  closeWindow(env, "w1");
  await boot(swB, env, "w1-reloaded");
  await asset(swB, "w1-reloaded");
  assert.ok(env.caches.stores.has(cacheOf("revA")), "A kept for a just-created page");
  openWindow(env, "w2");
  assert.equal((await asset(swB, "w2")).body, "A:/wb/js/main.js");
});

// ---------------------------------------------------------------------
// Late activation / requester remains on its old document
// ---------------------------------------------------------------------

test("R8 requester that never reloads (late activation, reload failure, busy deferral) stays on A across restarts", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  const requester = (await boot(swA, env, "w1"), env.clientsState.windows[0]);
  const swB = worker(env, "revB", "B", "1.3.3");
  await swB.install();
  await confirmAndActivate(env, swB, requester);
  for (let restart = 0; restart < 3; restart += 1) {
    env.clock.now += 6 * 60 * 60 * 1000;
    const sw = worker(env, "revB", "B", "1.3.3", "activated");
    assert.equal((await asset(sw, "w1")).body, "A:/wb/js/main.js");
    assert.equal((await asset(sw, "w1", "./config/shift-rules.json")).body, "A:/wb/config/shift-rules.json");
    const status = await sw.message({ type: UPDATE_MESSAGE.CLIENT_STATUS }, requester);
    assert.equal(status.ok, true);
    assert.equal(status.servedCacheName, cacheOf("revA"));
    assert.equal(status.activeCacheName, cacheOf("revB"));
  }
  assert.ok(env.caches.stores.has(cacheOf("revA")));
});

// ---------------------------------------------------------------------
// Fail closed
// ---------------------------------------------------------------------

test("R9 a page whose revision cache is gone gets an error, never another revision's asset", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  await boot(swA, env, "w1");
  const swB = worker(env, "revB", "B", "1.3.3");
  await swB.install();
  await confirmAndActivate(env, swB, env.clientsState.windows[0]);
  env.caches.stores.delete(cacheOf("revA")); // e.g. removed externally
  const result = await asset(swB, "w1");
  assert.equal(result.isError, true, `expected a network error, got ${result.body}`);
  assert.ok(!env.caches.stores.has(cacheOf("revA")), "must not recreate an empty revision cache");
});

test("R10 activation is refused when the requester's revision is not tracked (fail closed, update stays waiting)", async () => {
  const env = origin();
  await deployActive(env, "revA", "A", "1.3.2");
  // Window that did not boot through this worker (e.g. hard reload /
  // pre-tracking page): no revision record.
  const untracked = openWindow(env, "w-untracked");
  const swB = worker(env, "revB", "B", "1.3.3");
  await swB.install();
  for (const type of [UPDATE_MESSAGE.CHECK_ACTIVATION, UPDATE_MESSAGE.ACTIVATE]) {
    const reply = await swB.message({ type, userConfirmed: true }, untracked);
    assert.equal(reply.ok, false);
    assert.equal(reply.reason, "revision-unknown");
  }
  assert.equal(swB.skipWaitingCalls.length, 0);
});

test("R11 activation is refused when the requester's revision cache is missing", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  await boot(swA, env, "w1");
  env.caches.stores.delete(cacheOf("revA"));
  const swB = worker(env, "revB", "B", "1.3.3");
  await swB.install();
  const reply = await swB.message({ type: UPDATE_MESSAGE.ACTIVATE, userConfirmed: true }, env.clientsState.windows[0]);
  assert.equal(reply.ok, false);
  assert.equal(reply.reason, "revision-cache-missing");
  assert.equal(swB.skipWaitingCalls.length, 0);
});

// ---------------------------------------------------------------------
// Deletion deferral and metadata
// ---------------------------------------------------------------------

test("R12 no revision cache is deleted while another worker is installing or waiting", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  await boot(swA, env, "w1");
  const swB = worker(env, "revB", "B", "1.3.3");
  await swB.install();
  await confirmAndActivate(env, swB, env.clientsState.windows[0]);
  closeWindow(env, "w1");
  env.caches.stores.set(cacheOf("revC"), new Map()); // C is installing into this
  const swB2 = loadServiceWorker({
    scope: SCOPE,
    caches: env.caches,
    clientsState: env.clientsState,
    clock: env.clock,
    source: revisionSource("revB"),
    fetchImpl: deployment("B", "1.3.3"),
    ownState: "activated",
    registration: { installing: { state: "installing" }, waiting: null },
  });
  env.clock.now += 60 * 60 * 1000;
  await boot(swB2, env, "w2");
  await asset(swB2, "w2");
  assert.ok(env.caches.stores.has(cacheOf("revC")), "installing worker's cache untouched");
  assert.ok(env.caches.stores.has(cacheOf("revA")), "deletions deferred while an install is pending");
});

test("R13 lifecycle metadata is minimal: client id → revision cache name + timestamp only", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  await boot(swA, env, "w1");
  const metaName = extractConstString(swSource, "LIFECYCLE_CACHE_NAME");
  assert.ok(!metaName.startsWith(PREFIX), "metadata cache is outside the app-shell prefix");
  const entries = [...env.caches.stores.get(metaName).entries()];
  assert.equal(entries.length, 1);
  const [url, body] = entries[0];
  assert.ok(url.startsWith(SCOPE), "metadata keys are scoped to the app");
  assert.ok(url.endsWith(encodeURIComponent("w1")));
  assert.deepEqual(Object.keys(JSON.parse(body)).sort(), ["at", "cacheName"]);
  // Puts only ever go to the metadata cache.
  const puts = env.caches.log.filter((entry) => entry.op === "put");
  assert.ok(puts.length > 0 && puts.every((entry) => entry.cache === metaName));
});

test("R14 chained updates: a page booted under B is pinned to B when C activates", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  await boot(swA, env, "w1");
  const swB = worker(env, "revB", "B", "1.3.3");
  await swB.install();
  await confirmAndActivate(env, swB, env.clientsState.windows[0]);
  closeWindow(env, "w1");
  await boot(swB, env, "w2");
  const swC = worker(env, "revC", "C", "1.3.4");
  await swC.install();
  await confirmAndActivate(env, swC, env.clientsState.windows[0]);
  assert.equal((await asset(swC, "w2")).body, "B:/wb/js/main.js");
  const swC2 = worker(env, "revC", "C", "1.3.4", "activated");
  assert.equal((await asset(swC2, "w2")).body, "B:/wb/js/main.js");
});

// ---------------------------------------------------------------------
// REVISE 2 — unrecorded navigations / absent or malformed metadata
// ---------------------------------------------------------------------

const LIFECYCLE = "weighbridge-cleaner-lifecycle-v1";

// A successful response that is the app's real index.html (not a
// recovery page) — the fake deployments serve "<label>:/wb/index.html".
const isAppIndex = (result) => !result.isError && /^[A-Z]+:\/wb\/index\.html$/.test(result.body || "");
const isRecoveryPage = (result) =>
  !result.isError && result.status === 503 && /<html/i.test(result.body) && !/<script/i.test(result.body) && !/\.js|\.css/.test(result.body);

test("R15 Supervisor reproduction: lifecycle write fails for a crossing navigation → never old HTML + new JS", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  await boot(swA, env, "w1");
  const swB = worker(env, "revB", "B", "1.3.3");
  await swB.install();
  const reply = await swB.message({ type: UPDATE_MESSAGE.ACTIVATE, userConfirmed: true }, env.clientsState.windows[0]);
  assert.equal(reply.ok, true, "activation accepted (its storage probe succeeded)");
  env.caches.stores.putHook = async (_cacheName, url) => {
    if (url.endsWith("/w2")) throw new Error("QuotaExceededError (simulated)");
  };
  const nav = await swA.fetch({ url: "./index.html", mode: "navigate", resultingClientId: "w2" });
  env.caches.stores.putHook = null;
  swB.setOwnState("activating");
  await swB.activate();
  swB.setOwnState("activated");
  openWindow(env, "w2");
  const js = await asset(swB, "w2");
  assert.ok(!(isAppIndex(nav) && !js.isError), `mixed: nav=${nav.body} js=${js.body}`);
  assert.ok(!isAppIndex(nav), `the old app document must not be served unbound (got ${nav.body})`);
  assert.ok(isRecoveryPage(nav), "a static recovery page is shown instead");
  assert.equal(js.isError, true, `w2 must not receive B's main.js (got ${js.body})`);
});

test("R16 crossing navigation WITHOUT resultingClientId: recovery page, and no new-revision subresources", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  await boot(swA, env, "w1");
  const swB = worker(env, "revB", "B", "1.3.3");
  await swB.install();
  const nav = await swA.fetch({ url: "./index.html", mode: "navigate", resultingClientId: "" });
  await confirmAndActivate(env, swB, env.clientsState.windows[0], ["w2"]);
  assert.ok(!isAppIndex(nav), `an unbindable navigation must not get the app (got ${nav.body})`);
  assert.ok(isRecoveryPage(nav));
  const js = await asset(swB, "w2");
  assert.equal(js.isError, true, `got ${js.body}`);
});

test("R17 absent revision record: subresources fail closed (never the active revision), before and after a confirmed activation", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  openWindow(env, "ghost"); // a page with no record at all
  for (const url of ["./js/main.js", "./css/app.css", "./config/app-config.json", "./config/shift-rules.json"]) {
    const result = await asset(swA, "ghost", url);
    assert.equal(result.isError, true, `A served ${url} to an untracked page: ${result.body}`);
  }
  await boot(swA, env, "w1");
  const swB = worker(env, "revB", "B", "1.3.3");
  await swB.install();
  closeWindow(env, "ghost");
  await confirmAndActivate(env, swB, env.clientsState.windows.find((c) => c.id === "w1"), ["ghost"]);
  const result = await asset(swB, "ghost");
  assert.equal(result.isError, true, `B served an untracked page: ${result.body}`);
});

test("R18 malformed revision records fail closed (never assumed to be the active revision)", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  const lifecycle = await env.caches.open(LIFECYCLE);
  const base = `${SCOPE}__wb-lifecycle/client/`;
  const bad = {
    "not-json": "{oops",
    "no-name": JSON.stringify({ at: 1 }),
    "foreign-cache": JSON.stringify({ cacheName: "some-other-app-cache", at: 1 }),
    "number-name": JSON.stringify({ cacheName: 42, at: 1 }),
  };
  for (const [id, body] of Object.entries(bad)) {
    env.caches.stores.get(LIFECYCLE).set(base + encodeURIComponent(id), body);
    openWindow(env, id);
    const result = await asset(swA, id);
    assert.equal(result.isError, true, `${id}: got ${result.body}`);
  }
  void lifecycle;
});

test("R19 a failing metadata READ fails the request closed", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2"); // its revision cache exists
  openWindow(env, "w9");
  const realOpen = env.caches.open.bind(env.caches);
  env.caches.open = async (name) => {
    if (name === LIFECYCLE) throw new Error("storage read failure (simulated)");
    return realOpen(name);
  };
  const result = await asset(swA, "w9");
  env.caches.open = realOpen;
  assert.equal(result.isError, true, `got ${result.body}`);
});

test("R20 browser-initiated requests without a client: only manifest/icons are served; code/config are not", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  for (const url of ["./manifest.json", "./assets/icons/weighbridge-cleaner-icon.png", "./assets/icons/weighbridge-cleaner-icon-512.png"]) {
    const result = await asset(swA, "", url);
    assert.ok(!result.isError && result.body.startsWith("A:"), `${url} -> ${result.body}`);
  }
  for (const url of ["./js/main.js", "./config/app-config.json", "./css/app.css", "./index.html"]) {
    const result = await asset(swA, "", url);
    assert.equal(result.isError, true, `${url} without a client must fail closed, got ${result.body}`);
  }
});

test("R21 normal use stays usable: first install, controlled boot, and full OFFLINE reload of every shell file", async () => {
  const env = origin();
  // First install: the first page is uncontrolled (no fetch events at all).
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  // Go offline: the deployment is unreachable from now on.
  env.caches.stores.fetchImpl = async () => {
    throw new TypeError("offline");
  };
  for (const id of ["boot-1", "reload-1", "reload-2"]) {
    const nav = await boot(swA, env, id);
    assert.ok(isAppIndex(nav), `${id}: ${nav.body}`);
    for (const url of extractAppShellUrls(swSource)) {
      if (url === "./index.html") continue;
      const result = await asset(swA, id, url);
      assert.ok(!result.isError && result.body, `${id} ${url} offline`);
    }
    closeWindow(env, id);
  }
  // After a restart, still fine offline.
  const swA2 = worker(env, "revA", "A", "1.3.2", "activated");
  const nav = await boot(swA2, env, "after-restart");
  assert.ok(isAppIndex(nav));
  assert.equal((await asset(swA2, "after-restart")).body, "A:/wb/js/main.js");
});

test("R22 legacy 1.3.1 → 1.3.2 close-all/reopen migration stays usable", async () => {
  const { execFileSync } = await import("node:child_process");
  const legacySource = execFileSync("git", ["show", "7dbd4b7:service-worker.js"], { cwd: repoRootPath, encoding: "utf8" });
  const env = origin();
  const legacy = loadServiceWorker({
    scope: SCOPE,
    caches: env.caches,
    clientsState: env.clientsState,
    clock: env.clock,
    source: legacySource,
    fetchImpl: deployment("L", "1.3.1"),
    ownState: "installed",
  });
  await legacy.install();
  await legacy.activate();
  const legacyNav = await legacy.fetch({ url: "./index.html", mode: "navigate", resultingClientId: "old" });
  assert.equal(legacyNav.body, "L:/wb/index.html");
  // 1.3.2 installs and waits; the 1.3.1 window closes; natural activation.
  const swNew = worker(env, "revNew", "N", "1.3.2");
  await swNew.install();
  swNew.setOwnState("activating");
  await swNew.activate();
  swNew.setOwnState("activated");
  assert.ok(!env.caches.stores.has(`${PREFIX}023ae1d6c4f569bc`), "the 1.3.1 cache is removed at activation");
  const nav = await boot(swNew, env, "reopened");
  assert.equal(nav.body, "N:/wb/index.html");
  assert.equal((await asset(swNew, "reopened")).body, "N:/wb/js/main.js");
});

test("R23 a record write that resolves but is not stored (silent loss) is detected: recovery page, no app", async () => {
  const env = origin();
  const swA = await deployActive(env, "revA", "A", "1.3.2");
  env.caches.stores.putHook = async (_name, url) => (url.endsWith("/w-lost") ? "drop" : undefined);
  const nav = await swA.fetch({ url: "./index.html", mode: "navigate", resultingClientId: "w-lost" });
  env.caches.stores.putHook = null;
  assert.ok(!isAppIndex(nav), `got ${nav.body}`);
  assert.ok(isRecoveryPage(nav));
  openWindow(env, "w-lost");
  assert.equal((await asset(swA, "w-lost")).isError, true);
});

let failed = 0;
for (const { name, fn } of results) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${name}`);
    console.error(`  ${String(error.message || error).split("\n")[0]}`);
  }
}

console.log(`\n${results.length - failed}/${results.length} tests passed`);
if (failed > 0) process.exit(1);
