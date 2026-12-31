// OFFLINE-2 application-shell service worker (v1.3.2 lifecycle).
//
// Scope and design constraints (docs/OFFLINE_V2_ROADMAP.md OFFLINE-2,
// docs/OFFLINE_RISK_REGISTER.md R-05..R-13, R-19..R-21):
//   - Precaches a FIXED, explicit application-shell asset list
//     (APP_SHELL_URLS below) into one uniquely-named cache per revision.
//     No app-shell file and no user/operational data is ever written to
//     Cache Storage outside install. The only other write is the small
//     lifecycle-metadata record described below.
//   - CACHE_REVISION is a cache-fingerprint identifier, NOT the
//     application SemVer (config/app-config.json "version" is the only
//     source of truth for that). It changes whenever the app-shell asset
//     set or this file's own caching/lifecycle strategy changes — see
//     tests/offline2-service-worker.test.mjs and
//     tests/helpers/cache-revision.mjs, which compute this value
//     deterministically from the actual files.
//   - No unconditional self.skipWaiting() and no clients.claim() at all:
//     a newly-installed worker precaches into its own new cache and then
//     WAITS. By default it only activates once no page is still
//     controlled by the previous worker (the browser's default lifecycle).
//   - v1.3.2 narrow exception (R-11/R-19): a WAITING worker calls
//     self.skipWaiting() only from its message handler, only for an
//     explicit, user-confirmed WB_UPDATE_ACTIVATE request from an app
//     window, and only after validating HERE that (a) the requesting
//     window is the ONLY open window of this app, (b) the requesting
//     window's own revision is recorded and its revision cache exists, and
//     (c) lifecycle metadata can be written. Otherwise it refuses and the
//     update stays waiting (fail closed). This worker never reloads or
//     navigates any page.
//
// Revision isolation (R-07/R-21) — every page is served ONLY from the
// revision cache that answered its own navigation, for its whole life:
//   - Each navigation is answered from this worker's own revision cache,
//     and BEFORE the response is returned the worker persists one record
//     "page (resultingClientId) → revision cache name" in a separate
//     lifecycle-metadata cache (LIFECYCLE_CACHE_NAME). Records hold only
//     the opaque client id, the cache name and a timestamp — never files,
//     results, or operational data.
//   - Every app-shell subresource request is answered from the revision
//     cache recorded for its requesting page (event.clientId), read from
//     that persisted record — so it survives worker termination/restart,
//     applies to pages that existed before an activation (including a
//     requester that never reloads), and to a navigation that was answered
//     by the previous worker but whose document appears after activation.
//     A page's revision is never inferred from which or how many caches
//     exist.
//   - If the page id is not reported (no resultingClientId) or the record
//     cannot be written and read back, the navigation is answered with a
//     static, script-free recovery page instead of the app — an app
//     document is never served unless its revision is bound first.
//   - If a page's record is absent, malformed, or unreadable, or its
//     recorded revision cache is missing or lacks the asset, the request
//     fails with a network error. It is never answered from this worker's
//     revision by assumption, from a different revision, or from the
//     network (fail closed). Only the manifest and icons may be served
//     without a requesting page (browser-initiated installability fetches).
//   - A revision cache is deleted only when no open page and no
//     just-created page (record younger than RECORD_GRACE_MS) needs it,
//     and never while another worker is installing or waiting (that
//     worker may own a cache of the same name). Empty/failed-install and
//     untracked old revision caches are removed only at activation.
//   - Pages without a record therefore never run the app under this
//     worker: they either got the recovery page, or (pages from before
//     this tracking, e.g. 1.3.1) are controlled by an older worker until
//     every window closes. Refusing confirmed activation for an untracked
//     REQUESTER does not by itself protect other untracked pages; the
//     navigation-time binding above is what does.
//   - The fetch handler only intercepts same-origin GET requests that
//     either are a navigation request or exactly match a precached
//     app-shell URL, and always reads ONE named revision cache — never an
//     unscoped caches.match() across revisions.
//     Every other request (cross-origin — including the Google Apps
//     Script List DT/sync endpoint — non-GET, or any same-origin request
//     not on the app-shell allowlist) is left completely unintercepted,
//     so it goes to the real network exactly as if this worker did not
//     exist. Uploaded Excel files and generated cleaning results never
//     travel through fetch() at all (they are read in-memory via
//     FileReader/arrayBuffer), so they can never reach any cache by
//     construction.

const CACHE_PREFIX = "weighbridge-cleaner-shell-";
const CACHE_REVISION = "d08848f457e5cc40";
const CACHE_NAME = CACHE_PREFIX + CACHE_REVISION;

// Fixed, explicit application-shell allowlist. Every entry here is
// resolved relative to this file's own location (the site root) and must
// be a real, same-origin, GET-able static asset required for the app to
// boot and run cleaning fully offline. Do NOT add:
//   - tests/**, docs/**, samples/** (development/documentation only)
//   - the Google Apps Script endpoint (config/app-config.json
//     listDtEndpoint) — see R-10, must remain network-only
//   - uploaded Excel files or generated cleaning results — never cached
// See tests/offline2-service-worker.test.mjs for the automated coverage
// and exclusion checks against this exact list.
const APP_SHELL_URLS = [
  "./index.html",
  "./manifest.json",
  "./css/app.css",
  "./lib/sheetjs/xlsx.full.min.js",
  "./config/app-config.json",
  "./config/shift-rules.json",
  "./data/default-list-dt.json",
  "./assets/icons/weighbridge-cleaner-icon.png",
  "./assets/icons/weighbridge-cleaner-icon-512.png",
  "./js/main.js",
  "./js/core/app-settings.js",
  "./js/core/app-update.js",
  "./js/core/cleaning-orchestrator.js",
  "./js/core/datetime-conflict-store.js",
  "./js/core/datetime-utils.js",
  "./js/core/decimal-preference.js",
  "./js/core/excel-reader.js",
  "./js/core/source-ledger.js",
  "./js/core/reconciliation-weight.js",
  "./js/core/reconciliation.js",
  "./js/core/group-key.js",
  "./js/core/list-dt-manager.js",
  "./js/core/low-net-weight-store.js",
  "./js/core/net-weight-validation.js",
  "./js/core/normalizers.js",
  "./js/core/operation-activity.js",
  "./js/core/output-formatter.js",
  "./js/core/readiness.js",
  "./js/core/report-builder.js",
  "./js/core/schema-detector.js",
  "./js/core/service-worker-registration.js",
  "./js/core/shift-bucket-validator.js",
  "./js/core/shift-classifier.js",
  "./js/core/tsv-exporter.js",
  "./js/core/validation-engine.js",
  "./js/core/weighing-datetime.js",
  "./js/core/weight-exception-store.js",
  "./js/core/weight-integrity.js",
  "./js/profiles/esg/cleaner.js",
  "./js/profiles/esg/detector.js",
  "./js/profiles/hync/cleaner.js",
  "./js/profiles/hync/detector.js",
  "./js/profiles/slnc/cleaner.js",
  "./js/profiles/slnc/detector.js",
  "./js/ui/action-bar.js",
  "./js/ui/app-nav.js",
  "./js/ui/app-update-panel.js",
  "./js/ui/cleaning-overview-page.js",
  "./js/ui/clipboard-utils.js",
  "./js/ui/datetime-conflict-dialog.js",
  "./js/ui/decimal-format-selector.js",
  "./js/ui/dt-correction-model.js",
  "./js/ui/dt-correction-panel.js",
  "./js/ui/group-readiness.js",
  "./js/ui/group-status-presentation.js",
  "./js/ui/i18n.js",
  "./js/ui/import-page.js",
  "./js/ui/imported-file-list.js",
  "./js/ui/list-dt-page.js",
  "./js/ui/live-announcer.js",
  "./js/ui/low-net-weight-dialog.js",
  "./js/ui/profile-page.js",
  "./js/ui/result-page.js",
  "./js/ui/scroll-edge-indicators.js",
  "./js/ui/settings-panel.js",
  "./js/ui/shift-bucket.js",
  "./js/ui/table-utils.js",
  "./js/ui/theme-selector.js",
  "./js/ui/validation-panel.js",
  "./js/ui/view-all-modal.js",
  "./js/ui/weight-exception-dialog.js",
  "./js/ui/wrong-bucket-modal.js"
];

const APP_SHELL_ABSOLUTE_URLS = APP_SHELL_URLS.map((url) => new URL(url, self.location.href).href);
const INDEX_ABSOLUTE_URL = new URL("./index.html", self.location.href).href;
const APP_CONFIG_ABSOLUTE_URL = new URL("./config/app-config.json", self.location.href).href;
// Files with no app logic that the browser itself may request without a
// page (installability: manifest and icons).
const PAGE_INDEPENDENT_SHELL_URLS = APP_SHELL_ABSOLUTE_URLS.filter(
  (url) => url.endsWith("/manifest.json") || url.endsWith(".png")
);

// Lifecycle metadata (v1.3.2): one record per page, "client id → revision
// cache name". Deliberately OUTSIDE CACHE_PREFIX so revision cleanup can
// never delete it, and keyed under this registration's scope.
const LIFECYCLE_CACHE_NAME = "weighbridge-cleaner-lifecycle-v1";
const CLIENT_RECORD_BASE = new URL("./__wb-lifecycle/client/", self.registration.scope).href;
const LIFECYCLE_PROBE_URL = new URL("./__wb-lifecycle/probe", self.registration.scope).href;
// A navigation's page is not yet a visible client while its document is
// being created; its record keeps its revision alive for this long.
const RECORD_GRACE_MS = 5 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 30 * 1000;

// Page <-> worker update protocol (v1.3.2). Shared, by exact string, with
// js/core/app-update.js — a future worker must keep answering these so an
// older page can still drive its update.
const UPDATE_PROTOCOL_VERSION = 1;
const MSG_GET_VERSION_INFO = "WB_UPDATE_GET_VERSION_INFO";
const MSG_CHECK_ACTIVATION = "WB_UPDATE_CHECK_ACTIVATION";
const MSG_ACTIVATE = "WB_UPDATE_ACTIVATE";
const MSG_ACTIVATED_ELSEWHERE = "WB_UPDATE_ACTIVATED_ELSEWHERE";
const MSG_CLIENT_STATUS = "WB_UPDATE_CLIENT_STATUS";

// Set only by an accepted, user-confirmed MSG_ACTIVATE request; used only
// to make duplicate requests idempotent and to tell OTHER windows they now
// run a previous revision. Revision isolation never depends on it.
let confirmedActivation = null;

// Records never change for a page's lifetime, so a positive lookup may be
// memoized; the persisted record stays the source of truth after restart.
const clientRevisionMemo = new Map();
let cleanupInFlight = null;
let lastCleanupAt = 0;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      // cache.addAll() is atomic: if any single asset fails to fetch/cache,
      // the whole call rejects, install fails, and this worker never
      // reaches the activate/waiting state — the previously-active worker
      // and its cache are left completely untouched.
      // cache: "reload" bypasses the browser HTTP cache for every request,
      // so a static host's max-age can never hand this new revision a
      // stale copy of a file from the previous deployment (R-20).
      await cache.addAll(APP_SHELL_URLS.map((url) => new Request(url, { cache: "reload" })));
    })()
  );
});

// --- Lifecycle metadata ----------------------------------------------------

function clientRecordUrl(clientId) {
  return CLIENT_RECORD_BASE + encodeURIComponent(clientId);
}

// Persists "page → this revision" and reads it back; resolves only when
// the record is verifiably stored, otherwise throws (the caller then
// refuses to serve the app document — see respondToNavigation).
async function recordClientRevision(clientId) {
  const lifecycle = await caches.open(LIFECYCLE_CACHE_NAME);
  const record = JSON.stringify({ cacheName: CACHE_NAME, at: Date.now() });
  await lifecycle.put(clientRecordUrl(clientId), new Response(record, { headers: { "Content-Type": "application/json" } }));
  const stored = await lifecycle.match(clientRecordUrl(clientId));
  const verified = stored ? await stored.json().catch(() => null) : null;
  if (!verified || verified.cacheName !== CACHE_NAME) throw new Error("revision record not stored");
  clientRevisionMemo.set(clientId, CACHE_NAME);
}

// Returns the page's recorded revision cache name, or null when there is
// no usable record (absent, unparseable, or not naming one of this app's
// revision caches). A null result NEVER means "this worker's revision":
// callers fail closed. Storage errors propagate to the caller.
async function readClientRevision(clientId) {
  if (!clientId) return null;
  if (clientRevisionMemo.has(clientId)) return clientRevisionMemo.get(clientId);
  const lifecycle = await caches.open(LIFECYCLE_CACHE_NAME);
  const response = await lifecycle.match(clientRecordUrl(clientId));
  if (!response) return null;
  let record = null;
  try {
    record = await response.json();
  } catch {
    return null;
  }
  if (!record || typeof record.cacheName !== "string" || !record.cacheName.startsWith(CACHE_PREFIX)) return null;
  clientRevisionMemo.set(clientId, record.cacheName);
  return record.cacheName;
}

async function readAllClientRecords() {
  const lifecycle = await caches.open(LIFECYCLE_CACHE_NAME);
  const keys = await lifecycle.keys();
  const records = [];
  for (const key of keys) {
    if (!key.url.startsWith(CLIENT_RECORD_BASE)) continue;
    const response = await lifecycle.match(key.url);
    if (!response) continue;
    try {
      const record = await response.json();
      records.push({
        url: key.url,
        clientId: decodeURIComponent(key.url.slice(CLIENT_RECORD_BASE.length)),
        cacheName: record.cacheName,
        at: Number(record.at) || 0,
      });
    } catch {
      // A malformed record is kept (it may still protect a page) but
      // never used to pick a revision.
    }
  }
  return records;
}

async function canWriteLifecycleMetadata() {
  try {
    const lifecycle = await caches.open(LIFECYCLE_CACHE_NAME);
    await lifecycle.put(LIFECYCLE_PROBE_URL, new Response("ok"));
    await lifecycle.delete(LIFECYCLE_PROBE_URL);
    return true;
  } catch {
    return false;
  }
}

// Every open window of THIS app (scope-limited, so other apps sharing the
// origin are not counted), controlled or not, optionally excluding one.
async function listAppWindows(excludeClientId) {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  return windows.filter(
    (client) => client.url.startsWith(self.registration.scope) && client.id !== excludeClientId
  );
}

// --- Revision cache cleanup -----------------------------------------------

// Deletes revision caches no page can still need:
//   - kept: this worker's own cache; every cache recorded for an open page;
//     every cache recorded for a page created less than RECORD_GRACE_MS
//     ago (its document may not be a visible client yet);
//   - nothing is deleted while another worker is installing or waiting
//     (it may own a cache of the same name);
//   - caches that no record has ever pointed at (an empty cache from a
//     failed install, or an untracked old revision) are removed only at
//     activation, when no page can be using them unrecorded;
//   - records of pages that are gone (and past the grace period) are
//     pruned after their caches are handled.
async function reconcileRevisionCaches({ atActivation }) {
  if (self.registration.installing || self.registration.waiting) return;
  // Only the active (or activating) worker may delete: a superseded worker
  // finishing a last event must never remove the active revision's cache.
  const own = self.serviceWorker;
  if (own && own.state !== "activated" && own.state !== "activating") return;

  const records = await readAllClientRecords();
  const openIds = new Set((await listAppWindows(null)).map((client) => client.id));
  const now = Date.now();
  const needed = new Set([CACHE_NAME]);
  const recordedNames = new Set();
  const goneRecords = [];
  for (const record of records) {
    recordedNames.add(record.cacheName);
    if (openIds.has(record.clientId) || now - record.at < RECORD_GRACE_MS) needed.add(record.cacheName);
    else goneRecords.push(record);
  }

  const existing = await caches.keys();
  const deletable = existing.filter(
    (name) =>
      name.startsWith(CACHE_PREFIX) &&
      !needed.has(name) &&
      (recordedNames.has(name) || atActivation)
  );
  await Promise.all(deletable.map((name) => caches.delete(name)));

  const lifecycle = await caches.open(LIFECYCLE_CACHE_NAME);
  await Promise.all(
    goneRecords.map((record) => {
      clientRevisionMemo.delete(record.clientId);
      return lifecycle.delete(record.url);
    })
  );
}

function scheduleCleanup(force) {
  if (cleanupInFlight) return cleanupInFlight;
  if (!force && Date.now() - lastCleanupAt < CLEANUP_INTERVAL_MS) return null;
  lastCleanupAt = Date.now();
  cleanupInFlight = reconcileRevisionCaches({ atActivation: false })
    .catch(() => {})
    .then(() => {
      cleanupInFlight = null;
    });
  return cleanupInFlight;
}

async function activateAndCleanUp() {
  await reconcileRevisionCaches({ atActivation: true });
  if (!confirmedActivation) return;
  // Tell every other window still running a previous revision that the app
  // was updated elsewhere (best-effort; pages also ask via
  // MSG_CLIENT_STATUS). Pages are never reloaded from here.
  const others = await listAppWindows(confirmedActivation.requesterId);
  for (const client of others) {
    let served = null;
    try {
      served = await readClientRevision(client.id);
    } catch {
      served = null;
    }
    if (served !== CACHE_NAME) client.postMessage({ type: MSG_ACTIVATED_ELSEWHERE });
  }
}

self.addEventListener("activate", (event) => {
  event.waitUntil(activateAndCleanUp());
});

// --- Messages --------------------------------------------------------------

function replyTo(event, payload) {
  const port = event.ports && event.ports[0];
  if (port) port.postMessage({ protocol: UPDATE_PROTOCOL_VERSION, ...payload });
}

// True unless this worker can positively tell it is not the WAITING one
// (ServiceWorkerGlobalScope.serviceWorker is not available in every
// browser; the page also only ever messages registration.waiting).
function isThisWorkerWaiting() {
  const own = self.serviceWorker;
  return !own || own.state === "installed";
}

// Reads the version from THIS worker's own atomically-precached
// config/app-config.json — metadata that belongs to exactly this revision,
// never the network and never another revision's cache.
async function readOwnVersionInfo() {
  let version = null;
  try {
    const cache = await caches.open(CACHE_NAME);
    const response = await cache.match(APP_CONFIG_ABSOLUTE_URL);
    if (response) {
      const config = await response.json();
      if (typeof config.version === "string" && config.version.trim()) version = config.version.trim();
    }
  } catch {
    version = null;
  }
  return { ok: true, version, cacheRevision: CACHE_REVISION };
}

async function replyClientStatus(event) {
  const source = event.source;
  if (!source || typeof source.id !== "string") {
    replyTo(event, { ok: false, reason: "invalid-requester" });
    return;
  }
  let servedCacheName = null;
  try {
    servedCacheName = await readClientRevision(source.id);
  } catch {
    servedCacheName = null;
  }
  replyTo(event, {
    ok: true,
    known: servedCacheName !== null,
    servedCacheName,
    activeCacheName: CACHE_NAME,
  });
}

async function handleActivationRequest(event, { dryRun }) {
  const requester = event.source;
  if (!requester || requester.type !== "window" || typeof requester.id !== "string") {
    replyTo(event, { ok: false, reason: "invalid-requester" });
    return;
  }
  if (!requester.url || !requester.url.startsWith(self.registration.scope)) {
    replyTo(event, { ok: false, reason: "invalid-requester" });
    return;
  }
  if (!dryRun && confirmedActivation) {
    // Duplicate request: idempotent for the same window, refused for any
    // other — skipWaiting() is never requested twice.
    const sameRequester = confirmedActivation.requesterId === requester.id;
    replyTo(event, sameRequester ? { ok: true, activating: true, duplicate: true } : { ok: false, reason: "already-activating" });
    return;
  }
  if (!isThisWorkerWaiting()) {
    replyTo(event, { ok: false, reason: "not-waiting" });
    return;
  }
  if (!dryRun && event.data.userConfirmed !== true) {
    replyTo(event, { ok: false, reason: "not-confirmed" });
    return;
  }

  // Worker-level multiple-window guard: the page cannot see other windows
  // reliably, this registration can. Uncontrolled windows count too.
  const otherWindows = await listAppWindows(requester.id);
  if (otherWindows.length > 0) {
    replyTo(event, { ok: false, reason: "other-windows", otherWindowCount: otherWindows.length });
    return;
  }

  // Revision-isolation preconditions (fail closed): the requester must be
  // a tracked page whose own revision cache still exists, and lifecycle
  // metadata must be writable so pages created during activation are
  // tracked too. Otherwise the update stays waiting.
  let requesterRevision = null;
  try {
    requesterRevision = await readClientRevision(requester.id);
  } catch {
    requesterRevision = null;
  }
  if (!requesterRevision) {
    replyTo(event, { ok: false, reason: "revision-unknown" });
    return;
  }
  if (!(await caches.has(requesterRevision))) {
    replyTo(event, { ok: false, reason: "revision-cache-missing" });
    return;
  }
  if (!(await canWriteLifecycleMetadata())) {
    replyTo(event, { ok: false, reason: "lifecycle-storage-unavailable" });
    return;
  }

  if (dryRun) {
    replyTo(event, { ok: true, otherWindowCount: 0 });
    return;
  }

  confirmedActivation = { requesterId: requester.id };
  // Not awaited: Chromium resolves skipWaiting() only once activation
  // actually happens, and holds activation while the previous worker is
  // still serving a page (e.g. a navigation crossing this request). The
  // page is told "accepted" now and waits (bounded) for the real
  // activation, so it can report a delayed activation truthfully.
  self.skipWaiting().catch(() => {});
  replyTo(event, { ok: true, activating: true });
}

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;

  if (data.type === MSG_GET_VERSION_INFO) {
    event.waitUntil(readOwnVersionInfo().then((info) => replyTo(event, info)));
  } else if (data.type === MSG_CLIENT_STATUS) {
    event.waitUntil(replyClientStatus(event));
  } else if (data.type === MSG_CHECK_ACTIVATION) {
    event.waitUntil(handleActivationRequest(event, { dryRun: true }));
  } else if (data.type === MSG_ACTIVATE) {
    event.waitUntil(handleActivationRequest(event, { dryRun: false }));
  }
});

// --- Fetch -----------------------------------------------------------------

// Answers one app-shell request strictly from one named revision cache.
// A missing cache or asset is a network error — never another revision's
// file and never the network (which may hold a different deployment).
async function respondFromRevision(revisionCacheName, assetUrl) {
  if (!(await caches.has(revisionCacheName))) return Response.error();
  const cache = await caches.open(revisionCacheName);
  const cached = await cache.match(assetUrl);
  return cached || Response.error();
}

// Static, script-free page shown instead of the app when a page's revision
// cannot be bound. It loads nothing else, so it can never combine files
// from two revisions. (No "//" sequences: see the structural tests.)
function revisionRecoveryPage(reason) {
  const body = [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>Weighbridge Data Cleaner — please reopen</title></head>",
    '<body style="font-family: system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5">',
    "<h1>Weighbridge Data Cleaner could not open safely</h1>",
    "<p>This window could not be linked to one consistent version of the app's offline files, so the app was not started (to avoid mixing files from two versions). No data was changed: your List DT, pending sync entries and settings are kept.</p>",
    "<ol><li>Close every window and tab of this app, then open it again.</li>",
    "<li>If this keeps happening while you are online, press Ctrl+Shift+R to load the app directly from the site.</li>",
    "<li>If it still happens, the browser may be blocking or out of site storage (for example a private window or a full disk), or may not support the page tracking this app requires; use an up-to-date Chrome or Edge in a normal window.</li></ol>",
    '<hr><p lang="id"><strong>Aplikasi tidak dapat dibuka dengan aman.</strong> Jendela ini tidak dapat dikaitkan dengan satu versi file offline aplikasi yang konsisten, sehingga aplikasi tidak dijalankan (agar file dari dua versi tidak tercampur). Tidak ada data yang diubah. Tutup semua jendela/tab aplikasi ini lalu buka kembali; jika masih terjadi saat online, tekan Ctrl+Shift+R; jika tetap terjadi, gunakan Chrome atau Edge terbaru di jendela biasa.</p>',
    `<p style="color: #666; font-size: 0.85em">Reason: ${reason}</p>`,
    "</body></html>",
  ].join("\n");
  return new Response(body, {
    status: 503,
    statusText: "Service Unavailable",
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function respondToNavigation(event) {
  // The page this navigation creates is recorded as belonging to this
  // worker's revision BEFORE its index.html is returned, so its
  // subresources are bound to this revision even if a newer worker
  // activates while the document is still being created, and even after
  // worker restarts. If that binding cannot be established — the browser
  // does not report the new page's id, or the record cannot be written and
  // verified — the app document is NOT served (it could later receive
  // another revision's files): a static recovery page is returned instead.
  if (!event.resultingClientId) return revisionRecoveryPage("page-id-unavailable");
  try {
    await recordClientRevision(event.resultingClientId);
  } catch {
    return revisionRecoveryPage("revision-record-failed");
  }
  return respondFromRevision(CACHE_NAME, INDEX_ABSOLUTE_URL);
}

async function respondToShellAsset(event) {
  // Browser-initiated requests with no requesting page (e.g. manifest/icon
  // fetches for installation) carry no app logic; only those files are
  // served from this worker's own revision without a page record.
  if (!event.clientId) {
    return PAGE_INDEPENDENT_SHELL_URLS.includes(event.request.url)
      ? respondFromRevision(CACHE_NAME, event.request.url)
      : Response.error();
  }
  // Every page-requested file comes only from the revision recorded for
  // that page. No usable record (absent, malformed, unreadable) is a
  // network error — never this worker's revision by assumption, never the
  // network.
  let recorded = null;
  try {
    recorded = await readClientRevision(event.clientId);
  } catch {
    return Response.error();
  }
  if (!recorded) return Response.error();
  return respondFromRevision(recorded, event.request.url);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") return;

  const requestUrl = new URL(request.url);
  if (requestUrl.origin !== self.location.origin) return;

  const isNavigation = request.mode === "navigate";
  const isKnownShellAsset = APP_SHELL_ABSOLUTE_URLS.includes(request.url);
  if (!isNavigation && !isKnownShellAsset) return;

  event.respondWith(isNavigation ? respondToNavigation(event) : respondToShellAsset(event));

  // Opportunistic, throttled cleanup (every navigation, otherwise at most
  // every CLEANUP_INTERVAL_MS). Runs after a worker restart too.
  const cleanup = scheduleCleanup(isNavigation);
  if (cleanup) event.waitUntil(cleanup);
});
