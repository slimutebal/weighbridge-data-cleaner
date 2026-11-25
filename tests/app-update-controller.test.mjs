// v1.3.2 user-controlled update — page-side controller tests for
// js/core/app-update.js, driven with fake ServiceWorker / Registration /
// Container objects (tests/helpers/fake-service-worker-client.mjs) and the
// real MessageChannel. Run with
//   node tests/app-update-controller.test.mjs
//
// Covers: first install vs upgrade, existing waiting worker, update
// installed after a manual check, check/network/install failures, no
// automatic activation/reload, cancel, explicit confirmation, busy-operation
// gating, multiple-window refusal, replaced/missing waiting worker,
// timeouts, duplicate clicks, persisted data untouched, listener dedupe.

import assert from "node:assert/strict";
import {
  createAppUpdateController,
  describeUpdateState,
  UPDATE_MESSAGE,
  RELOAD_MARKER_KEY,
} from "../js/core/app-update.js";
import {
  FakeWorker,
  FakeRegistration,
  FakeContainer,
  memoryStorage,
  tick,
} from "./helpers/fake-service-worker-client.mjs";

// Persisted operational data the update flow must never touch.
const PERSISTED = {
  "weighbridge.listDt.cache.v1": JSON.stringify({ records: [{ dt_id: "SCM-HLG 958", contractor: "PT A" }] }),
  "weighbridge.listDt.pendingSync.v1": JSON.stringify([{ dt_id: "SCM-LIM 221", contractor: "PT B" }]),
  "weighbridge-language": "id",
  "weighbridge.themeMode.v1": "dark",
  "weighbridge.decimalSeparator.v1": ",",
};

// Any direct localStorage access by the controller is a failure.
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  get() {
    throw new Error("app-update.js must never access localStorage");
  },
});

// A worker that behaves like service-worker.js's message handler.
function cooperativeWorker(name, { version = "1.3.3", otherWindows = 0, state = "installed" } = {}) {
  return new FakeWorker(name, state, (message) => {
    if (message.type === UPDATE_MESSAGE.GET_VERSION_INFO) return { ok: true, version, cacheRevision: "revB" };
    if (message.type === UPDATE_MESSAGE.CHECK_ACTIVATION) {
      return otherWindows ? { ok: false, reason: "other-windows", otherWindowCount: otherWindows } : { ok: true, otherWindowCount: 0 };
    }
    if (message.type === UPDATE_MESSAGE.ACTIVATE) {
      if (message.userConfirmed !== true) return { ok: false, reason: "not-confirmed" };
      return otherWindows ? { ok: false, reason: "other-windows", otherWindowCount: otherWindows } : { ok: true, activating: true };
    }
    return undefined;
  });
}

function setup({
  registration,
  controller = "default",
  busy = [],
  storage = memoryStorage(PERSISTED),
  timeouts = { check: 200, versionQuery: 100, message: 100, activation: 150 },
  isOnline = () => true,
  isSecureContext = true,
  noContainer = false,
} = {}) {
  const container = noContainer ? null : new FakeContainer(controller === "default" ? registration && registration.active : controller);
  const reloads = [];
  const busyRef = { value: busy };
  const ctrl = createAppUpdateController({
    container,
    isSecureContext,
    registrationPromise: Promise.resolve(registration || null),
    runningVersion: "1.3.2",
    getActiveOperations: () => busyRef.value,
    reload: () => reloads.push(Date.now()),
    storage,
    isOnline,
    timeouts,
  });
  return { ctrl, container, reloads, busyRef, storage };
}

function messagesOfType(worker, type) {
  return worker.received.filter((message) => message.type === type);
}

function assertPersistedIntact(storage) {
  for (const [key, value] of Object.entries(PERSISTED)) {
    assert.equal(storage.getItem(key), value, `${key} must be preserved`);
  }
}

const results = [];
function test(name, fn) {
  results.push({ name, fn });
}

// ---------------------------------------------------------------------
// Support detection
// ---------------------------------------------------------------------

test("insecure origin, unsupported browser, and failed registration are reported distinctly with no controls", async () => {
  const insecure = setup({ isSecureContext: false, noContainer: true });
  await insecure.ctrl.start();
  assert.equal(insecure.ctrl.getState().support, "insecure");
  assert.equal(describeUpdateState(insecure.ctrl.getState()).messageKey, "update.status.insecure");

  const unsupported = setup({ noContainer: true });
  await unsupported.ctrl.start();
  assert.equal(describeUpdateState(unsupported.ctrl.getState()).messageKey, "update.status.unsupported");

  const failedReg = setup({ registration: null });
  await failedReg.ctrl.start();
  const vm = describeUpdateState(failedReg.ctrl.getState());
  assert.equal(vm.messageKey, "update.status.registrationFailed");
  for (const { ctrl } of [insecure, unsupported, failedReg]) {
    const view = describeUpdateState(ctrl.getState());
    assert.equal(view.canCheck, false);
    assert.equal(view.canApply, false);
  }
});

// ---------------------------------------------------------------------
// First install vs upgrade
// ---------------------------------------------------------------------

test("first installation is 'offline support being prepared', never 'update ready', even while briefly installed", async () => {
  const first = new FakeWorker("W1", "installing");
  const registration = new FakeRegistration({ installing: first });
  const { ctrl, reloads } = setup({ registration, controller: null });
  await ctrl.start();
  assert.equal(ctrl.getState().firstInstall, "preparing");
  assert.equal(describeUpdateState(ctrl.getState()).messageKey, "update.status.firstInstallPreparing");

  // The first worker passes through "installed" with registration.waiting
  // set, on its way to activating — that must not read as an upgrade.
  registration.installing = null;
  registration.waiting = first;
  first.setState("installed");
  assert.equal(ctrl.getState().waiting, null);
  assert.equal(describeUpdateState(ctrl.getState()).canApply, false);

  registration.waiting = null;
  registration.active = first;
  first.setState("activated");
  assert.equal(ctrl.getState().firstInstall, "ready");
  assert.equal(describeUpdateState(ctrl.getState()).messageKey, "update.status.firstInstallReady");
  assert.equal(reloads.length, 0, "first install never reloads");
});

test("first installation failure is reported as such (not as an update failure)", async () => {
  const first = new FakeWorker("W1", "installing");
  const registration = new FakeRegistration({ installing: first });
  const { ctrl } = setup({ registration, controller: null });
  await ctrl.start();
  registration.failInstall(first);
  assert.equal(ctrl.getState().firstInstall, "failed");
  assert.equal(ctrl.getState().download, "idle");
  assert.equal(describeUpdateState(ctrl.getState()).messageKey, "update.status.firstInstallFailed");
});

test("an already-waiting worker at startup is shown ready with the version IT reports", async () => {
  const active = new FakeWorker("A", "activated");
  const waiting = cooperativeWorker("B", { version: "1.3.3" });
  const registration = new FakeRegistration({ active, waiting });
  const { ctrl } = setup({ registration });
  await ctrl.start();
  assert.deepEqual(ctrl.getState().waiting, { version: null, versionStatus: "pending" });
  await tick(20);
  assert.deepEqual(ctrl.getState().waiting, { version: "1.3.3", versionStatus: "known" });
  const vm = describeUpdateState(ctrl.getState());
  assert.equal(vm.messageKey, "update.status.readyWithVersion");
  assert.equal(vm.params.version, "1.3.3");
  assert.equal(vm.canApply, true);
  assert.equal(ctrl.getState().runningVersion, "1.3.2", "running and waiting versions are distinct");
});

test("a waiting worker that does not report a version is shown as 'update ready' without a guessed version", async () => {
  const active = new FakeWorker("A", "activated");
  const silent = new FakeWorker("B", "installed", null);
  const registration = new FakeRegistration({ active, waiting: silent });
  const { ctrl } = setup({ registration });
  await ctrl.start();
  await tick(150);
  assert.deepEqual(ctrl.getState().waiting, { version: null, versionStatus: "unknown" });
  assert.equal(describeUpdateState(ctrl.getState()).messageKey, "update.status.ready");
});

// ---------------------------------------------------------------------
// Manual check
// ---------------------------------------------------------------------

test("manual check: downloading is not ready; ready only after the worker reaches 'installed'", async () => {
  const active = new FakeWorker("A", "activated");
  const registration = new FakeRegistration({ active });
  const next = cooperativeWorker("B", { state: "installing" });
  registration.updateImpl = async () => {
    registration.startInstall(next);
    return registration;
  };
  const { ctrl, reloads } = setup({ registration });
  await ctrl.start();
  await ctrl.checkForUpdates();
  assert.equal(registration.updateCalls, 1);
  assert.equal(ctrl.getState().check, "idle", "a found update is never recorded as 'no update'");
  assert.equal(ctrl.getState().download, "installing");
  assert.equal(ctrl.getState().waiting, null);
  const vm = describeUpdateState(ctrl.getState());
  assert.equal(vm.messageKey, "update.status.installing");
  assert.equal(vm.canApply, false);

  registration.finishInstall(next);
  await tick(20);
  assert.equal(ctrl.getState().download, "idle");
  assert.equal(ctrl.getState().waiting.version, "1.3.3");
  assert.equal(describeUpdateState(ctrl.getState()).canApply, true);
  assert.equal(messagesOfType(next, UPDATE_MESSAGE.ACTIVATE).length, 0, "becoming ready never activates");
  assert.equal(reloads.length, 0, "becoming ready never reloads");
});

test("manual check with no new worker reports 'no newer version' only after a successful check", async () => {
  const registration = new FakeRegistration({ active: new FakeWorker("A", "activated") });
  const { ctrl } = setup({ registration });
  await ctrl.start();
  assert.equal(describeUpdateState(ctrl.getState()).messageKey, "update.status.idle");
  await ctrl.checkForUpdates();
  assert.equal(ctrl.getState().check, "noUpdate");
  assert.equal(describeUpdateState(ctrl.getState()).messageKey, "update.status.noUpdate");
});

test("network, offline, and timeout check failures are never reported as 'up to date'", async () => {
  const cases = [
    { name: "network", isOnline: () => true, impl: async () => Promise.reject(new TypeError("Failed to fetch")), key: "update.status.checkFailedNetwork" },
    { name: "offline", isOnline: () => false, impl: async () => Promise.reject(new TypeError("Failed to fetch")), key: "update.status.checkFailedOffline" },
    { name: "timeout", isOnline: () => true, impl: () => new Promise(() => {}), key: "update.status.checkFailedTimeout" },
  ];
  for (const { name, isOnline, impl, key } of cases) {
    const registration = new FakeRegistration({ active: new FakeWorker("A", "activated") });
    registration.updateImpl = impl;
    const { ctrl } = setup({ registration, isOnline });
    await ctrl.start();
    await ctrl.checkForUpdates();
    const vm = describeUpdateState(ctrl.getState());
    assert.equal(ctrl.getState().check, "failed", name);
    assert.equal(vm.messageKey, key, name);
    assert.notEqual(vm.messageKey, "update.status.noUpdate", name);
    assert.equal(vm.canCheck, true, `${name}: Check must be available again`);
  }
});

test("a failed check does not hide an update that is already fully downloaded", async () => {
  const registration = new FakeRegistration({ active: new FakeWorker("A", "activated"), waiting: cooperativeWorker("B") });
  registration.updateImpl = async () => Promise.reject(new TypeError("offline"));
  const { ctrl } = setup({ registration, isOnline: () => false });
  await ctrl.start();
  await ctrl.checkForUpdates();
  await tick(20);
  const vm = describeUpdateState(ctrl.getState());
  assert.equal(vm.messageKey, "update.status.readyWithVersion");
  assert.equal(vm.noteKey, "update.note.checkFailedStillReady");
  assert.equal(vm.canApply, true);
});

test("failed update download (precache) leaves the current version in use, with no Update Now", async () => {
  const registration = new FakeRegistration({ active: new FakeWorker("A", "activated") });
  const next = new FakeWorker("B", "installing");
  registration.updateImpl = async () => {
    registration.startInstall(next);
    return registration;
  };
  const { ctrl } = setup({ registration });
  await ctrl.start();
  await ctrl.checkForUpdates();
  registration.failInstall(next);
  const vm = describeUpdateState(ctrl.getState());
  assert.equal(ctrl.getState().download, "failed");
  assert.equal(vm.messageKey, "update.status.installFailed");
  assert.equal(vm.canApply, false);
});

test("duplicate Check clicks run a single registration.update()", async () => {
  const registration = new FakeRegistration({ active: new FakeWorker("A", "activated") });
  let release;
  registration.updateImpl = () => new Promise((resolve) => (release = () => resolve(registration)));
  const { ctrl } = setup({ registration });
  await ctrl.start();
  const a = ctrl.checkForUpdates();
  const b = ctrl.checkForUpdates();
  assert.equal(describeUpdateState(ctrl.getState()).canCheck, false, "Check is disabled while checking");
  release();
  await Promise.all([a, b]);
  assert.equal(registration.updateCalls, 1);
});

// ---------------------------------------------------------------------
// No automatic activation / reload
// ---------------------------------------------------------------------

test("lifecycle events alone never activate or reload", async () => {
  const active = new FakeWorker("A", "activated");
  const registration = new FakeRegistration({ active });
  const { ctrl, container, reloads } = setup({ registration });
  await ctrl.start();
  const next = cooperativeWorker("B", { state: "installing" });
  registration.startInstall(next);
  registration.finishInstall(next);
  await tick(20);
  // Activated by someone else (e.g. the narrow multi-window race).
  registration.activateWaiting(container);
  await tick(5);
  assert.equal(reloads.length, 0);
  assert.equal(messagesOfType(next, UPDATE_MESSAGE.ACTIVATE).length, 0);
  assert.equal(ctrl.getState().activatedElsewhere, true);
  const vm = describeUpdateState(ctrl.getState());
  assert.equal(vm.messageKey, "update.status.activatedElsewhere");
  assert.equal(vm.applyKey, "update.reloadToFinish");
});

test("an ACTIVATED_ELSEWHERE message from the worker is surfaced without reloading", async () => {
  const registration = new FakeRegistration({ active: new FakeWorker("A", "activated") });
  const { ctrl, container, reloads } = setup({ registration });
  await ctrl.start();
  assert.ok(container.startMessagesCalls >= 1, "worker messages must be enabled");
  container.dispatchEvent(Object.assign(new Event("message"), { data: { type: UPDATE_MESSAGE.ACTIVATED_ELSEWHERE } }));
  assert.equal(ctrl.getState().activatedElsewhere, true);
  assert.equal(reloads.length, 0);
});

// ---------------------------------------------------------------------
// Confirmation, cancel, explicit activation
// ---------------------------------------------------------------------

async function readyController(options = {}) {
  const active = new FakeWorker("A", "activated");
  const waiting = options.waitingWorker || cooperativeWorker("B", options.workerOptions);
  const registration = new FakeRegistration({ active, waiting });
  const env = setup({ registration, ...options });
  await env.ctrl.start();
  await tick(20);
  return { ...env, registration, active, waiting };
}

test("Cancel leaves the session, waiting update, and storage intact (no activation, no reload)", async () => {
  const { ctrl, waiting, reloads, storage, registration } = await readyController();
  const prepared = await ctrl.prepareActivation();
  assert.equal(prepared.ok, true);
  assert.equal(prepared.mode, "activate");
  assert.equal(prepared.version, "1.3.3");
  assert.equal(ctrl.getState().activation, "confirming");
  ctrl.cancelActivation();
  assert.equal(ctrl.getState().activation, "idle");
  assert.equal(registration.waiting, waiting);
  assert.equal(waiting.state, "installed");
  assert.equal(messagesOfType(waiting, UPDATE_MESSAGE.ACTIVATE).length, 0);
  assert.equal(reloads.length, 0);
  assert.equal(storage.getItem(RELOAD_MARKER_KEY), null);
  assertPersistedIntact(storage);
  assert.equal(describeUpdateState(ctrl.getState()).canApply, true, "Update Now still available after Cancel");
});

test("confirmation sends exactly one confirmed ACTIVATE to the prepared worker, then reloads once", async () => {
  const { ctrl, waiting, reloads, storage, registration, container } = await readyController();
  await ctrl.prepareActivation();
  const pending = ctrl.confirmActivation();
  await tick(10);
  assert.equal(ctrl.getState().activation, "activating");
  const activateMessages = messagesOfType(waiting, UPDATE_MESSAGE.ACTIVATE);
  assert.equal(activateMessages.length, 1);
  assert.equal(activateMessages[0].userConfirmed, true);
  assert.equal(reloads.length, 0, "no reload before the worker has actually activated");
  registration.activateWaiting(container);
  const result = await pending;
  assert.equal(result.ok, true);
  assert.equal(reloads.length, 1);
  assert.equal(ctrl.getState().activation, "reloading");
  assert.equal(ctrl.getState().activatedElsewhere, false, "own activation is not 'elsewhere'");
  const marker = JSON.parse(storage.getItem(RELOAD_MARKER_KEY));
  assert.equal(marker.fromVersion, "1.3.2");
  assertPersistedIntact(storage);
});

test("confirmActivation without a prepared confirmation does nothing", async () => {
  const { ctrl, waiting, reloads } = await readyController();
  const result = await ctrl.confirmActivation();
  assert.equal(result.ok, false);
  assert.equal(messagesOfType(waiting, UPDATE_MESSAGE.ACTIVATE).length, 0);
  assert.equal(reloads.length, 0);
});

test("duplicate Update Now / confirm clicks activate once and reload once", async () => {
  const { ctrl, waiting, reloads, registration, container } = await readyController();
  const [p1, p2] = await Promise.all([ctrl.prepareActivation(), ctrl.prepareActivation()]);
  assert.equal([p1, p2].filter((r) => r.ok).length, 1, "only one confirmation may open");
  const c1 = ctrl.confirmActivation();
  const c2 = ctrl.confirmActivation();
  await tick(10);
  registration.activateWaiting(container);
  await Promise.all([c1, c2]);
  assert.equal(messagesOfType(waiting, UPDATE_MESSAGE.ACTIVATE).length, 1);
  assert.equal(reloads.length, 1);
});

test("reload-loop guard: a fresh page after the confirmed reload shows 'updated' once and never reloads", async () => {
  const storage = memoryStorage({ ...PERSISTED, [RELOAD_MARKER_KEY]: JSON.stringify({ fromVersion: "1.3.2", at: Date.now() }) });
  const registration = new FakeRegistration({ active: new FakeWorker("B", "activated") });
  const { ctrl, reloads } = setup({ registration, storage });
  await ctrl.start();
  assert.deepEqual(ctrl.getState().justUpdated, { fromVersion: "1.3.2" });
  assert.equal(storage.getItem(RELOAD_MARKER_KEY), null, "marker consumed exactly once");
  assert.equal(describeUpdateState(ctrl.getState()).messageKey, "update.status.justUpdated");
  assert.equal(reloads.length, 0);
  assertPersistedIntact(storage);

  const stale = memoryStorage({ [RELOAD_MARKER_KEY]: JSON.stringify({ fromVersion: "1.0.0", at: Date.now() - 3600_000 }) });
  const second = setup({ registration, storage: stale });
  await second.ctrl.start();
  assert.equal(second.ctrl.getState().justUpdated, null, "a stale marker is ignored");
});

// ---------------------------------------------------------------------
// Busy operations
// ---------------------------------------------------------------------

test("Update Now is refused while cleaning / List DT work is in flight (before the confirmation opens)", async () => {
  for (const busy of [["cleaning"], ["listDtSave"], ["listDtSync"], ["listDtUpdate"]]) {
    const { ctrl, waiting, reloads } = await readyController({ busy });
    const result = await ctrl.prepareActivation();
    assert.equal(result.ok, false);
    assert.equal(result.reason, "busy");
    assert.equal(ctrl.getState().activation, "blockedBusy");
    assert.deepEqual(ctrl.getState().busyOperations, busy);
    assert.equal(waiting.received.filter((m) => m.type !== UPDATE_MESSAGE.GET_VERSION_INFO).length, 0);
    assert.equal(reloads.length, 0);
    assert.equal(describeUpdateState(ctrl.getState()).canApply, true, "retry stays possible");
  }
});

test("work that starts after the confirmation opened blocks the confirmed activation", async () => {
  const { ctrl, waiting, reloads, busyRef, storage } = await readyController();
  await ctrl.prepareActivation();
  busyRef.value = ["cleaning"];
  const result = await ctrl.confirmActivation();
  assert.equal(result.reason, "busy");
  assert.equal(messagesOfType(waiting, UPDATE_MESSAGE.ACTIVATE).length, 0);
  assert.equal(reloads.length, 0);
  assert.equal(storage.getItem(RELOAD_MARKER_KEY), null);
});

// ---------------------------------------------------------------------
// Multiple windows
// ---------------------------------------------------------------------

test("other open app windows block before confirmation, with a count and a retry path", async () => {
  const { ctrl, waiting, reloads } = await readyController({ workerOptions: { otherWindows: 2 } });
  const result = await ctrl.prepareActivation();
  assert.equal(result.reason, "other-windows");
  const vm = describeUpdateState(ctrl.getState());
  assert.equal(vm.messageKey, "update.status.blockedWindows");
  assert.equal(vm.params.count, 2);
  assert.equal(vm.canApply, true);
  assert.equal(messagesOfType(waiting, UPDATE_MESSAGE.ACTIVATE).length, 0);
  assert.equal(reloads.length, 0);
});

test("a window opened after the dry run is still caught by the worker's own check at ACTIVATE time", async () => {
  let otherWindows = 0;
  const waiting = new FakeWorker("B", "installed", (message) => {
    if (message.type === UPDATE_MESSAGE.GET_VERSION_INFO) return { ok: true, version: "1.3.3" };
    if (message.type === UPDATE_MESSAGE.CHECK_ACTIVATION) return { ok: true, otherWindowCount: 0 };
    if (message.type === UPDATE_MESSAGE.ACTIVATE) {
      return otherWindows ? { ok: false, reason: "other-windows", otherWindowCount: otherWindows } : { ok: true };
    }
  });
  const { ctrl, reloads, registration } = await readyController({ waitingWorker: waiting });
  assert.equal((await ctrl.prepareActivation()).ok, true);
  otherWindows = 1;
  const result = await ctrl.confirmActivation();
  assert.equal(result.reason, "other-windows");
  assert.equal(ctrl.getState().activation, "blockedWindows");
  assert.equal(registration.waiting, waiting, "update stays waiting");
  assert.equal(reloads.length, 0);
});

// ---------------------------------------------------------------------
// Missing / replaced waiting worker, timeouts
// ---------------------------------------------------------------------

test("a waiting worker replaced between confirmation and proceed is never activated", async () => {
  const { ctrl, waiting, reloads, registration } = await readyController();
  await ctrl.prepareActivation();
  const newer = cooperativeWorker("C", { version: "1.3.4", state: "installing" });
  registration.startInstall(newer);
  registration.finishInstall(newer); // old waiting becomes redundant
  const result = await ctrl.confirmActivation();
  assert.equal(result.reason, "changed");
  assert.equal(messagesOfType(waiting, UPDATE_MESSAGE.ACTIVATE).length, 0);
  assert.equal(messagesOfType(newer, UPDATE_MESSAGE.ACTIVATE).length, 0, "the newer, unreviewed worker is not activated either");
  assert.equal(reloads.length, 0);
  await tick(20);
  assert.equal(ctrl.getState().waiting.version, "1.3.4", "state now describes the newer waiting worker");
});

test("a waiting worker that disappears clears 'ready' and disables Update Now", async () => {
  const { ctrl, waiting, registration } = await readyController();
  registration.waiting = null;
  waiting.setState("redundant");
  assert.equal(ctrl.getState().waiting, null);
  assert.equal(describeUpdateState(ctrl.getState()).canApply, false);
  const result = await ctrl.prepareActivation();
  assert.equal(result.ok, false);
});

test("an unresponsive waiting worker times out (bounded) and controls are usable again", async () => {
  const mute = new FakeWorker("B", "installed", null);
  const { ctrl, reloads } = await readyController({ waitingWorker: mute });
  const started = Date.now();
  const result = await ctrl.prepareActivation();
  assert.ok(Date.now() - started < 1000);
  assert.equal(result.reason, "no-response");
  const vm = describeUpdateState(ctrl.getState());
  assert.equal(vm.messageKey, "update.status.failedNoResponse");
  assert.equal(vm.canApply, true);
  assert.equal(vm.canCheck, true);
  assert.equal(reloads.length, 0);
});

test("activation that never completes times out without reloading; a late activation asks for a confirmed reload", async () => {
  const { ctrl, reloads, registration, container, storage } = await readyController();
  await ctrl.prepareActivation();
  const result = await ctrl.confirmActivation(); // worker accepts but never activates in time
  assert.equal(result.reason, "timeout");
  assert.equal(describeUpdateState(ctrl.getState()).messageKey, "update.status.failedTimeout");
  assert.equal(reloads.length, 0);

  registration.activateWaiting(container); // finally activates later
  await tick(5);
  assert.equal(ctrl.getState().activation, "activatedPendingReload");
  assert.equal(ctrl.getState().activatedElsewhere, false);
  assert.equal(reloads.length, 0, "a late controllerchange never reloads by itself");

  const prepared = await ctrl.prepareActivation();
  assert.equal(prepared.mode, "reload");
  ctrl.cancelActivation();
  assert.equal(ctrl.getState().activation, "activatedPendingReload", "cancel keeps the reload-needed state");
  assert.equal(reloads.length, 0);
  await ctrl.prepareActivation();
  await ctrl.confirmActivation();
  assert.equal(reloads.length, 1);
  assertPersistedIntact(storage);
});

test("the waiting worker becoming redundant during activation fails cleanly", async () => {
  const { ctrl, reloads, waiting } = await readyController();
  await ctrl.prepareActivation();
  const pending = ctrl.confirmActivation();
  await tick(10);
  waiting.setState("redundant");
  const result = await pending;
  assert.equal(result.reason, "replaced");
  assert.equal(describeUpdateState(ctrl.getState()).messageKey, "update.status.failedReplaced");
  assert.equal(reloads.length, 0);
});

// ---------------------------------------------------------------------
// v1.3.2 REVISE: revision status and fail-closed refusals
// ---------------------------------------------------------------------

test("a page served a previous revision without any controllerchange learns it at start (crossing navigation)", async () => {
  const activeB = new FakeWorker("B", "activated", (message) => {
    if (message.type === UPDATE_MESSAGE.CLIENT_STATUS) {
      return { ok: true, known: true, servedCacheName: "shell-revA", activeCacheName: "shell-revB" };
    }
  });
  const registration = new FakeRegistration({ active: activeB });
  const { ctrl, reloads } = setup({ registration, controller: activeB });
  await ctrl.start();
  await tick(20);
  assert.equal(ctrl.getState().activatedElsewhere, true);
  const vm = describeUpdateState(ctrl.getState());
  assert.equal(vm.messageKey, "update.status.activatedElsewhere");
  assert.equal(vm.applyKey, "update.reloadToFinish");
  assert.equal(reloads.length, 0, "never reloaded automatically");
});

test("a current-revision page, or an older worker that does not answer, is not flagged", async () => {
  for (const responder of [
    (m) => (m.type === UPDATE_MESSAGE.CLIENT_STATUS ? { ok: true, known: true, servedCacheName: "x", activeCacheName: "x" } : undefined),
    (m) => (m.type === UPDATE_MESSAGE.CLIENT_STATUS ? { ok: true, known: false, servedCacheName: null, activeCacheName: "x" } : undefined),
    null,
  ]) {
    const active = new FakeWorker("A", "activated", responder);
    const { ctrl } = setup({ registration: new FakeRegistration({ active }), controller: active });
    await ctrl.start();
    await tick(150);
    assert.equal(ctrl.getState().activatedElsewhere, false);
  }
});

test("worker refusals that mean 'cannot isolate revisions' fail closed: no retry button, no reload, update stays waiting", async () => {
  for (const reason of ["revision-unknown", "revision-cache-missing", "lifecycle-storage-unavailable"]) {
    for (const stage of ["dry-run", "activate"]) {
      const waiting = new FakeWorker("B", "installed", (message) => {
        if (message.type === UPDATE_MESSAGE.GET_VERSION_INFO) return { ok: true, version: "1.3.3" };
        if (message.type === UPDATE_MESSAGE.CHECK_ACTIVATION) {
          return stage === "dry-run" ? { ok: false, reason } : { ok: true, otherWindowCount: 0 };
        }
        if (message.type === UPDATE_MESSAGE.ACTIVATE) return { ok: false, reason };
      });
      const { ctrl, reloads, registration, storage } = await readyController({ waitingWorker: waiting });
      const prepared = await ctrl.prepareActivation();
      const result = stage === "dry-run" ? prepared : await ctrl.confirmActivation();
      assert.equal(result.ok, false, `${reason}/${stage}`);
      assert.equal(result.reason, reason);
      const vm = describeUpdateState(ctrl.getState());
      assert.equal(vm.messageKey, "update.status.failedUnsafe", `${reason}/${stage}`);
      assert.equal(vm.canApply, false, "retrying from this window cannot become safe");
      assert.equal(registration.waiting, waiting);
      assert.equal(reloads.length, 0);
      assert.equal(storage.getItem(RELOAD_MARKER_KEY), null, "no success claimed");
    }
  }
});

// ---------------------------------------------------------------------
// Listener / subscription hygiene
// ---------------------------------------------------------------------

test("start() is idempotent: one set of container/registration listeners, one update() per check", async () => {
  const registration = new FakeRegistration({ active: new FakeWorker("A", "activated") });
  const counts = { controllerchange: 0, message: 0, updatefound: 0 };
  const { ctrl, container } = setup({ registration });
  const wrap = (target) => {
    const original = target.addEventListener.bind(target);
    target.addEventListener = (type, fn, opts) => {
      if (type in counts) counts[type] += 1;
      return original(type, fn, opts);
    };
  };
  wrap(container);
  wrap(registration);
  await Promise.all([ctrl.start(), ctrl.start(), ctrl.start()]);
  assert.deepEqual(counts, { controllerchange: 1, message: 1, updatefound: 1 });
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
