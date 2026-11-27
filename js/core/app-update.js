// User-controlled application update (v1.3.2).
//
// DOM-independent state machine behind Settings → "Application Update".
// It reuses the one service-worker registration created by
// js/core/service-worker-registration.js and never registers again.
//
// What an "update" is here: the deployed static app files at the SAME
// origin and path this page was opened from, as precached by a newer
// service worker (service-worker.js). It is not a GitHub download and not
// an update of a local checkout.
//
// Lifecycle rules (docs/OFFLINE_RISK_REGISTER.md R-11/R-19):
//   - "Update ready" only when the registration has a WAITING worker
//     (state "installed" — its atomic precache finished) AND an active
//     worker exists. With no active worker it is the first installation
//     of offline support, never an upgrade.
//   - The waiting worker's version is shown only if that worker reports
//     it from its own precached config/app-config.json; otherwise the UI
//     says "update ready" without guessing a version. A version string
//     fetched from the network never marks anything ready.
//   - Nothing here activates or reloads on its own. updatefound,
//     statechange, and controllerchange only update state. The single
//     reload call happens inside confirmActivation()/the reload
//     confirmation, i.e. only after the user confirmed in this window.
//   - Activation is refused while cleaning or a List DT update/save/sync
//     is in flight (js/core/operation-activity.js), checked before the
//     confirmation opens and again right before the activation request.
//   - The waiting worker itself refuses activation while any other window
//     of the app is open (worker-side guard in service-worker.js).
//   - Every wait is bounded by a timeout and ends in a visible state; no
//     control is left disabled forever.

export const UPDATE_PROTOCOL_VERSION = 1;

// Exact strings shared with service-worker.js.
export const UPDATE_MESSAGE = Object.freeze({
  GET_VERSION_INFO: "WB_UPDATE_GET_VERSION_INFO",
  CHECK_ACTIVATION: "WB_UPDATE_CHECK_ACTIVATION",
  ACTIVATE: "WB_UPDATE_ACTIVATE",
  ACTIVATED_ELSEWHERE: "WB_UPDATE_ACTIVATED_ELSEWHERE",
  CLIENT_STATUS: "WB_UPDATE_CLIENT_STATUS",
});

// Worker refusals meaning "this window cannot be updated in place without
// risking mixed versions" — fail closed: the update stays waiting and the
// operator is told to close all app windows and reopen (no retry button).
export const UNSAFE_ACTIVATION_REASONS = Object.freeze([
  "revision-unknown",
  "revision-cache-missing",
  "lifecycle-storage-unavailable",
]);

// sessionStorage key (this one key only — no other storage is touched)
// used to show "updated from vX" once after the confirmed reload.
export const RELOAD_MARKER_KEY = "weighbridge.appUpdate.reloadMarker.v1";
const RELOAD_MARKER_MAX_AGE_MS = 5 * 60 * 1000;

export const DEFAULT_UPDATE_TIMEOUTS = Object.freeze({
  check: 30000,
  versionQuery: 4000,
  message: 5000,
  activation: 20000,
});

export class UpdateTimeoutError extends Error {
  constructor() {
    super("Timed out");
    this.name = "UpdateTimeoutError";
  }
}

class UpdateReplacedError extends Error {
  constructor() {
    super("Waiting worker became redundant");
    this.name = "UpdateReplacedError";
  }
}

function normalizeVersion(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function initialState(runningVersion) {
  return {
    support: "pending", // "pending" | "supported" | "unsupported" | "insecure" | "registrationFailed"
    runningVersion: normalizeVersion(runningVersion),
    firstInstall: "none", // "none" | "preparing" | "ready" | "failed"
    check: "idle", // "idle" | "checking" | "noUpdate" | "failed"
    checkFailure: null, // "offline" | "timeout" | "network"
    download: "idle", // "idle" | "installing" | "failed"
    waiting: null, // null | { version: string|null, versionStatus: "pending"|"known"|"unknown" }
    // "idle" | "preparing" | "confirming" | "activating" | "reloading" |
    // "blockedBusy" | "blockedWindows" | "changed" | "failed" | "activatedPendingReload"
    activation: "idle",
    activationFailure: null, // "no-response" | "timeout" | "replaced" | "rejected"
    activationFailureReason: null,
    confirmMode: null, // "activate" | "reload" while activation === "confirming"
    busyOperations: [],
    otherWindowCount: 0,
    activatedElsewhere: false,
    justUpdated: null, // null | { fromVersion: string|null }
  };
}

const LOCKED_ACTIVATION_STATES = new Set(["preparing", "activating", "reloading"]);

export function createAppUpdateController({
  container = null,
  isSecureContext = true,
  registrationPromise = Promise.resolve(null),
  runningVersion = null,
  getActiveOperations = () => [],
  reload = () => {},
  storage = null,
  isOnline = () => true,
  timeouts = {},
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  now = () => Date.now(),
} = {}) {
  const limits = { ...DEFAULT_UPDATE_TIMEOUTS, ...timeouts };
  const listeners = new Set();
  const watchedWorkers = new WeakSet();
  const workersPastInstall = new WeakSet();

  let state = initialState(runningVersion);
  let registration = null;
  let startPromise = null;
  let checkPromise = null;
  let waitingWorker = null; // the worker state.waiting describes
  let confirmingWorker = null; // the worker an open confirmation was prepared for
  let activationRequestedWorker = null; // worker this window asked to activate
  let activationBeforeReloadConfirm = "idle";

  function getState() {
    return state;
  }

  function setState(patch) {
    if (!patch || !Object.keys(patch).length) return;
    state = { ...state, ...patch };
    listeners.forEach((fn) => {
      try {
        fn(state);
      } catch (error) {
        console.error("App update listener failed:", error);
      }
    });
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function withTimeout(promise, ms) {
    return new Promise((resolve, reject) => {
      const timer = setTimer(() => reject(new UpdateTimeoutError()), ms);
      Promise.resolve(promise).then(
        (value) => {
          clearTimer(timer);
          resolve(value);
        },
        (error) => {
          clearTimer(timer);
          reject(error);
        }
      );
    });
  }

  // One request/one reply over a dedicated MessageChannel, bounded by a
  // timeout. A worker that disappeared, is redundant, or predates this
  // protocol simply never answers — which surfaces as a timeout.
  function postMessageWithReply(worker, message, timeoutMs) {
    return new Promise((resolve, reject) => {
      const channel = new MessageChannel();
      let settled = false;
      let timer = null;
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimer(timer);
        channel.port1.onmessage = null;
        channel.port1.close();
        fn(value);
      };
      timer = setTimer(() => finish(reject, new UpdateTimeoutError()), timeoutMs);
      channel.port1.onmessage = (event) => finish(resolve, event.data || {});
      try {
        worker.postMessage({ protocol: UPDATE_PROTOCOL_VERSION, ...message }, [channel.port2]);
      } catch (error) {
        finish(reject, error);
      }
    });
  }

  function consumeReloadMarker() {
    if (!storage) return;
    let raw = null;
    try {
      raw = storage.getItem(RELOAD_MARKER_KEY);
      if (raw !== null) storage.removeItem(RELOAD_MARKER_KEY);
    } catch {
      return;
    }
    if (!raw) return;
    try {
      const marker = JSON.parse(raw);
      if (marker && typeof marker.at === "number" && now() - marker.at < RELOAD_MARKER_MAX_AGE_MS) {
        setState({ justUpdated: { fromVersion: normalizeVersion(marker.fromVersion) } });
      }
    } catch {
      // Ignore a malformed marker.
    }
  }

  function writeReloadMarker() {
    if (!storage) return;
    try {
      storage.setItem(RELOAD_MARKER_KEY, JSON.stringify({ fromVersion: state.runningVersion, at: now() }));
    } catch {
      // Best-effort only: the update itself does not depend on it.
    }
  }

  function watchWorker(worker) {
    if (!worker || watchedWorkers.has(worker)) return;
    watchedWorkers.add(worker);
    if (worker.state !== "installing" && worker.state !== "parsed") workersPastInstall.add(worker);
    worker.addEventListener("statechange", () => onWorkerStateChange(worker));
  }

  function onWorkerStateChange(worker) {
    if (worker.state === "installed" || worker.state === "activating" || worker.state === "activated") {
      workersPastInstall.add(worker);
    }
    if (worker.state === "redundant" && !workersPastInstall.has(worker) && registration) {
      // Its install (atomic precache) failed — unless a newer download
      // already superseded it, in which case that one is being tracked.
      const supersededByNewer = registration.installing && registration.installing !== worker;
      if (!supersededByNewer) {
        if (!registration.active) setState({ firstInstall: "failed" });
        else setState({ download: "failed" });
      }
    }
    evaluateRegistration();
  }

  async function queryWaitingVersion(worker) {
    let version = null;
    try {
      const reply = await postMessageWithReply(
        worker,
        { type: UPDATE_MESSAGE.GET_VERSION_INFO },
        limits.versionQuery
      );
      if (reply && reply.ok === true) version = normalizeVersion(reply.version);
    } catch {
      version = null;
    }
    if (worker !== waitingWorker) return; // replaced meanwhile: ignore stale answer
    setState({ waiting: { version, versionStatus: version ? "known" : "unknown" } });
  }

  // Re-derives download/waiting/first-install state from the registration
  // itself (the source of truth), so it is correct no matter when Settings
  // is opened or what happened while it was closed.
  function evaluateRegistration() {
    if (!registration) return;
    const { installing, waiting, active } = registration;
    watchWorker(installing);
    watchWorker(waiting);
    watchWorker(active);

    const patch = {};

    if (!active) {
      // No previous version exists: this is the first installation of
      // offline support, never an upgrade.
      if (installing || waiting) patch.firstInstall = "preparing";
    } else if (state.firstInstall === "preparing" && !installing && !waiting) {
      patch.firstInstall = "ready";
    }

    if (active) {
      if (installing) patch.download = "installing";
      else if (state.download === "installing") patch.download = "idle";

      if (waiting && waiting.state === "installed") {
        if (waiting !== waitingWorker) {
          waitingWorker = waiting;
          patch.waiting = { version: null, versionStatus: "pending" };
          queryWaitingVersion(waiting);
        }
      } else if (waitingWorker) {
        waitingWorker = null;
        patch.waiting = null;
      }
    }

    if (!patch.waiting && state.waiting && !waitingWorker) patch.waiting = null;
    setState(patch);
  }

  function onControllerChange() {
    const controller = container ? container.controller : null;
    if (activationRequestedWorker && controller === activationRequestedWorker) {
      // Our own confirmed activation. The confirm flow handles it; if that
      // flow already gave up (timeout), ask the user to reload — never
      // reload automatically here.
      if (state.activation !== "activating" && state.activation !== "reloading") {
        setState({ activation: "activatedPendingReload" });
      }
      evaluateRegistration();
      return;
    }
    // Activated by another window (only possible in the narrow race the
    // worker-side guard cannot close). No automatic reload. A controller
    // simply going away (e.g. unregistered in DevTools) is not an update.
    if (!controller) return;
    setState({ activatedElsewhere: true });
    evaluateRegistration();
  }

  function onContainerMessage(event) {
    const data = event && event.data;
    if (data && data.type === UPDATE_MESSAGE.ACTIVATED_ELSEWHERE && !activationRequestedWorker) {
      setState({ activatedElsewhere: true });
    }
  }

  function start() {
    if (startPromise) return startPromise;
    startPromise = (async () => {
      consumeReloadMarker();
      if (!isSecureContext) {
        setState({ support: "insecure" });
        return;
      }
      if (!container) {
        setState({ support: "unsupported" });
        return;
      }
      container.addEventListener("controllerchange", onControllerChange);
      container.addEventListener("message", onContainerMessage);
      if (typeof container.startMessages === "function") container.startMessages();

      let reg = null;
      try {
        reg = await registrationPromise;
      } catch {
        reg = null;
      }
      if (!reg) {
        setState({ support: "registrationFailed" });
        return;
      }
      registration = reg;
      registration.addEventListener("updatefound", () => evaluateRegistration());
      setState({ support: "supported" });
      evaluateRegistration();
      queryOwnRevisionStatus();
    })();
    return startPromise;
  }

  // Asks the controlling worker which revision serves THIS window. A page
  // whose navigation was answered by the previous worker but which
  // appeared after an activation never sees a controllerchange; this is
  // how it learns it is running a previous revision. Best-effort: an older
  // worker that does not know the message simply never answers.
  async function queryOwnRevisionStatus() {
    const controller = container && container.controller;
    if (!controller) return;
    let reply;
    try {
      reply = await postMessageWithReply(controller, { type: UPDATE_MESSAGE.CLIENT_STATUS }, limits.message);
    } catch {
      return;
    }
    if (!reply || reply.ok !== true || reply.known !== true) return;
    if (reply.servedCacheName === reply.activeCacheName) return;
    if (activationRequestedWorker) {
      if (state.activation !== "activating" && state.activation !== "reloading") {
        setState({ activation: "activatedPendingReload" });
      }
      return;
    }
    setState({ activatedElsewhere: true });
  }

  function unsafeRefusal(reason) {
    setState({ activation: "failed", activationFailure: "unsafe", activationFailureReason: reason, confirmMode: null });
    return { ok: false, reason };
  }

  function isActivationLocked() {
    return LOCKED_ACTIVATION_STATES.has(state.activation);
  }

  // Manual check: asks the browser to re-fetch service-worker.js from the
  // same origin/path (registration.update()). Its bytes change whenever any
  // app-shell file changes (CACHE_REVISION fingerprint), so a successful
  // check with no new worker means the deployed shell is unchanged.
  function checkForUpdates() {
    if (checkPromise) return checkPromise;
    if (state.support !== "supported" || !registration || isActivationLocked()) {
      return Promise.resolve(state);
    }
    checkPromise = (async () => {
      setState({ check: "checking", checkFailure: null });
      try {
        await withTimeout(registration.update(), limits.check);
      } catch (error) {
        let failure = "network";
        if (error instanceof UpdateTimeoutError) failure = "timeout";
        else if (isOnline() === false) failure = "offline";
        setState({ check: "failed", checkFailure: failure });
        evaluateRegistration();
        return;
      }
      evaluateRegistration();
      const found = Boolean(registration.installing || (registration.waiting && registration.active));
      setState({ check: found ? "idle" : "noUpdate" });
    })()
      .catch((error) => {
        console.error("Update check failed unexpectedly:", error);
        setState({ check: "failed", checkFailure: "network" });
      })
      .then(() => {
        checkPromise = null;
        return state;
      });
    return checkPromise;
  }

  function blockActivationIfBusy() {
    const busy = getActiveOperations();
    if (!busy.length) return null;
    setState({ activation: "blockedBusy", busyOperations: busy });
    return { ok: false, reason: "busy", busyOperations: busy };
  }

  function needsReloadOnly() {
    return state.activation === "activatedPendingReload" || state.activatedElsewhere;
  }

  // Step 1 of "Update Now": validates everything that can be validated
  // before showing the confirmation. Never activates anything.
  async function prepareActivation() {
    if (state.support !== "supported" || isActivationLocked() || state.activation === "confirming") {
      return { ok: false, reason: "in-progress" };
    }

    if (needsReloadOnly()) {
      const busy = getActiveOperations();
      if (busy.length) {
        setState({ busyOperations: busy });
        return { ok: false, reason: "busy", busyOperations: busy };
      }
      activationBeforeReloadConfirm = state.activation;
      setState({ activation: "confirming", confirmMode: "reload", busyOperations: [] });
      return { ok: true, mode: "reload" };
    }

    const worker = registration ? registration.waiting : null;
    if (!worker || worker !== waitingWorker || !registration.active || worker.state !== "installed") {
      evaluateRegistration();
      setState({ activation: "changed" });
      return { ok: false, reason: "no-waiting" };
    }

    const initialBlock = blockActivationIfBusy();
    if (initialBlock) return initialBlock;

    setState({
      activation: "preparing",
      activationFailure: null,
      activationFailureReason: null,
      otherWindowCount: 0,
      busyOperations: [],
    });

    let reply;
    try {
      reply = await postMessageWithReply(worker, { type: UPDATE_MESSAGE.CHECK_ACTIVATION }, limits.message);
    } catch {
      setState({ activation: "failed", activationFailure: "no-response" });
      return { ok: false, reason: "no-response" };
    }

    if (registration.waiting !== worker || worker.state !== "installed") {
      evaluateRegistration();
      setState({ activation: "changed" });
      return { ok: false, reason: "changed" };
    }
    if (!reply || reply.ok !== true) {
      if (reply && reply.reason === "other-windows") {
        setState({ activation: "blockedWindows", otherWindowCount: Number(reply.otherWindowCount) || 1 });
        return { ok: false, reason: "other-windows", otherWindowCount: Number(reply.otherWindowCount) || 1 };
      }
      const reason = (reply && reply.reason) || "unknown";
      if (UNSAFE_ACTIVATION_REASONS.includes(reason)) return unsafeRefusal(reason);
      setState({ activation: "failed", activationFailure: "rejected", activationFailureReason: reason });
      return { ok: false, reason };
    }

    // An operation can start while the waiting worker answers the preflight.
    const preflightBlock = blockActivationIfBusy();
    if (preflightBlock) return preflightBlock;

    confirmingWorker = worker;
    setState({ activation: "confirming", confirmMode: "activate" });
    return { ok: true, mode: "activate", version: state.waiting ? state.waiting.version : null };
  }

  // Cancel: the session, the waiting worker, and its cache are untouched.
  function cancelActivation() {
    if (state.activation !== "confirming") return;
    const mode = state.confirmMode;
    confirmingWorker = null;
    setState({
      activation: mode === "reload" ? activationBeforeReloadConfirm : "idle",
      confirmMode: null,
    });
  }

  function reloadNow() {
    if (state.activation === "reloading") return { ok: false, reason: "in-progress" };
    const busy = getActiveOperations();
    if (busy.length) {
      setState({ activation: "activatedPendingReload", busyOperations: busy, confirmMode: null });
      return { ok: false, reason: "busy", busyOperations: busy };
    }
    writeReloadMarker();
    setState({ activation: "reloading", confirmMode: null });
    reload();
    return { ok: true };
  }

  function waitForActivation(worker, ms) {
    return new Promise((resolve, reject) => {
      if (worker.state === "activated") {
        resolve();
        return;
      }
      if (worker.state === "redundant") {
        reject(new UpdateReplacedError());
        return;
      }
      let timer = null;
      const done = (fn, value) => {
        clearTimer(timer);
        worker.removeEventListener("statechange", onChange);
        fn(value);
      };
      function onChange() {
        if (worker.state === "activated") done(resolve);
        else if (worker.state === "redundant") done(reject, new UpdateReplacedError());
      }
      timer = setTimer(() => done(reject, new UpdateTimeoutError()), ms);
      worker.addEventListener("statechange", onChange);
    });
  }

  // Step 2 of "Update Now", called only from the confirmation's proceed
  // button. Re-validates, asks the waiting worker to activate (the worker
  // re-checks other windows itself), waits (bounded) for activation, then
  // performs this window's one reload.
  async function confirmActivation() {
    if (state.activation !== "confirming") return { ok: false, reason: "not-confirming" };

    if (state.confirmMode === "reload") return reloadNow();

    const worker = confirmingWorker;
    confirmingWorker = null;
    if (!worker || registration.waiting !== worker || worker.state !== "installed") {
      evaluateRegistration();
      setState({ activation: "changed", confirmMode: null });
      return { ok: false, reason: "changed" };
    }

    const busy = getActiveOperations();
    if (busy.length) {
      setState({ activation: "blockedBusy", busyOperations: busy, confirmMode: null });
      return { ok: false, reason: "busy", busyOperations: busy };
    }

    setState({ activation: "activating", confirmMode: null, activationFailure: null, activationFailureReason: null });
    activationRequestedWorker = worker;

    let reply;
    try {
      reply = await postMessageWithReply(
        worker,
        { type: UPDATE_MESSAGE.ACTIVATE, userConfirmed: true },
        limits.message
      );
    } catch {
      // The request may or may not have reached the worker. Keep
      // activationRequestedWorker so a late activation is recognized as
      // ours (→ "reload to finish"), never auto-reloaded.
      setState({ activation: "failed", activationFailure: "no-response" });
      return { ok: false, reason: "no-response" };
    }

    if (!reply || reply.ok !== true) {
      activationRequestedWorker = null;
      if (reply && reply.reason === "other-windows") {
        setState({ activation: "blockedWindows", otherWindowCount: Number(reply.otherWindowCount) || 1 });
        return { ok: false, reason: "other-windows" };
      }
      const reason = (reply && reply.reason) || "unknown";
      if (UNSAFE_ACTIVATION_REASONS.includes(reason)) return unsafeRefusal(reason);
      setState({ activation: "failed", activationFailure: "rejected", activationFailureReason: reason });
      return { ok: false, reason };
    }

    try {
      await waitForActivation(worker, limits.activation);
    } catch (error) {
      if (error instanceof UpdateReplacedError) {
        activationRequestedWorker = null;
        setState({ activation: "failed", activationFailure: "replaced" });
        evaluateRegistration();
        return { ok: false, reason: "replaced" };
      }
      setState({ activation: "failed", activationFailure: "timeout" });
      return { ok: false, reason: "timeout" };
    }

    return reloadNow();
  }

  return {
    start,
    getState,
    subscribe,
    checkForUpdates,
    prepareActivation,
    confirmActivation,
    cancelActivation,
  };
}

// Pure view-model for the Settings section: which message to show and
// which buttons are usable. Message keys live in js/ui/i18n.js.
export function describeUpdateState(state) {
  const vm = {
    messageKey: "update.status.idle",
    params: {},
    tone: "info",
    canCheck: false,
    canApply: false,
    applyKey: "update.updateNow",
    noteKey: null,
  };

  if (state.support === "pending") return { ...vm, messageKey: "update.status.initializing" };
  if (state.support === "unsupported") return { ...vm, messageKey: "update.status.unsupported", tone: "warning" };
  if (state.support === "insecure") return { ...vm, messageKey: "update.status.insecure", tone: "warning" };
  if (state.support === "registrationFailed") {
    return { ...vm, messageKey: "update.status.registrationFailed", tone: "warning" };
  }

  const locked = LOCKED_ACTIVATION_STATES.has(state.activation) || state.activation === "confirming";
  vm.canCheck = state.check !== "checking" && !locked;
  const hasWaiting = Boolean(state.waiting);
  const canActivate = hasWaiting && !locked;
  const runningVersion = state.runningVersion || "?";

  switch (state.activation) {
    case "reloading":
      return { ...vm, messageKey: "update.status.reloading" };
    case "activating":
      return { ...vm, messageKey: "update.status.activating" };
    case "preparing":
      return { ...vm, messageKey: "update.status.preparing" };
    case "confirming":
      return { ...vm, messageKey: "update.status.confirming" };
    case "activatedPendingReload":
      return {
        ...vm,
        messageKey: "update.status.activatedPendingReload",
        tone: "warning",
        canApply: true,
        applyKey: "update.reloadToFinish",
        params: { operations: state.busyOperations },
        noteKey: state.busyOperations.length ? "update.note.busy" : null,
      };
    default:
      break;
  }

  if (state.activatedElsewhere) {
    return {
      ...vm,
      messageKey: "update.status.activatedElsewhere",
      params: { version: runningVersion, operations: state.busyOperations },
      tone: "warning",
      canApply: true,
      applyKey: "update.reloadToFinish",
      noteKey: state.busyOperations.length ? "update.note.busy" : null,
    };
  }

  switch (state.activation) {
    case "blockedBusy":
      return {
        ...vm,
        messageKey: "update.status.blockedBusy",
        params: { operations: state.busyOperations },
        tone: "warning",
        canApply: canActivate,
      };
    case "blockedWindows":
      return {
        ...vm,
        messageKey: "update.status.blockedWindows",
        params: { count: state.otherWindowCount },
        tone: "warning",
        canApply: canActivate,
      };
    case "changed":
      if (hasWaiting || state.download === "installing") break; // fall through to the fresh status
      return { ...vm, messageKey: "update.status.changed", tone: "warning" };
    case "failed": {
      const keyByFailure = {
        "no-response": "update.status.failedNoResponse",
        timeout: "update.status.failedTimeout",
        replaced: "update.status.failedReplaced",
        rejected: "update.status.failedRejected",
        unsafe: "update.status.failedUnsafe",
      };
      return {
        ...vm,
        messageKey: keyByFailure[state.activationFailure] || "update.status.failedRejected",
        params: { reason: state.activationFailureReason || state.activationFailure || "" },
        tone: "error",
        // Fail closed: retrying from this window cannot become safe.
        canApply: state.activationFailure === "unsafe" ? false : canActivate,
      };
    }
    default:
      break;
  }

  if (state.firstInstall === "preparing") return { ...vm, messageKey: "update.status.firstInstallPreparing" };
  if (state.firstInstall === "failed") {
    return { ...vm, messageKey: "update.status.firstInstallFailed", tone: "warning" };
  }
  if (state.download === "installing") return { ...vm, messageKey: "update.status.installing" };

  if (hasWaiting) {
    const version = state.waiting.version;
    return {
      ...vm,
      messageKey: version ? "update.status.readyWithVersion" : "update.status.ready",
      params: { version: version || "" },
      tone: "success",
      canApply: canActivate,
      noteKey:
        state.check === "failed"
          ? "update.note.checkFailedStillReady"
          : state.download === "failed"
            ? "update.note.newerDownloadFailed"
            : null,
    };
  }

  if (state.download === "failed") return { ...vm, messageKey: "update.status.installFailed", tone: "warning" };
  if (state.check === "checking") return { ...vm, messageKey: "update.status.checking" };
  if (state.check === "failed") {
    const keyByFailure = {
      offline: "update.status.checkFailedOffline",
      timeout: "update.status.checkFailedTimeout",
      network: "update.status.checkFailedNetwork",
    };
    return {
      ...vm,
      messageKey: keyByFailure[state.checkFailure] || "update.status.checkFailedNetwork",
      tone: "warning",
    };
  }
  if (state.check === "noUpdate") return { ...vm, messageKey: "update.status.noUpdate", tone: "success" };
  if (state.firstInstall === "ready") return { ...vm, messageKey: "update.status.firstInstallReady" };
  if (state.justUpdated) {
    return {
      ...vm,
      messageKey: "update.status.justUpdated",
      params: { fromVersion: state.justUpdated.fromVersion || "?", version: runningVersion },
      tone: "success",
    };
  }
  return vm;
}

// --- App singleton -------------------------------------------------------

let singleton = null;

function safeSessionStorage() {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : null;
  } catch {
    return null;
  }
}

// Called once from js/main.js with the memoized registration promise.
// Repeated calls return the same controller (no duplicate listeners).
export function initAppUpdateController({ registrationPromise, runningVersion, getActiveOperations }) {
  if (singleton) return singleton;
  const hasServiceWorker = typeof navigator !== "undefined" && "serviceWorker" in navigator;
  singleton = createAppUpdateController({
    container: hasServiceWorker ? navigator.serviceWorker : null,
    isSecureContext: typeof window === "undefined" || window.isSecureContext !== false,
    registrationPromise,
    runningVersion,
    getActiveOperations,
    reload: () => window.location.reload(),
    storage: safeSessionStorage(),
    isOnline: () => typeof navigator === "undefined" || navigator.onLine !== false,
  });
  singleton.start();
  return singleton;
}

export function getAppUpdateController() {
  return singleton;
}
