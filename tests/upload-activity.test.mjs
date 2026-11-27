// Drives both upload entry points through the real import page, workbook
// reader, shift validator, operation tracker and update controller.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { createAppUpdateController, UPDATE_MESSAGE } from "../js/core/app-update.js";
import { runCleaning } from "../js/core/cleaning-orchestrator.js";
import { getActiveOperations, OPERATION, subscribeOperations } from "../js/core/operation-activity.js";
import { mountImportPage } from "../js/ui/import-page.js";
import { FakeContainer, FakeRegistration, FakeWorker } from "./helpers/fake-service-worker-client.mjs";

const require = createRequire(import.meta.url);
globalThis.XLSX = require("../lib/sheetjs/xlsx.full.min.js");
globalThis.localStorage = new Map();
localStorage.getItem = localStorage.get.bind(localStorage);
localStorage.setItem = localStorage.set.bind(localStorage);
globalThis.fetch = async (url) => {
  const data = await readFile(new URL(url, new URL("../", import.meta.url)), "utf8");
  return { ok: true, json: async () => JSON.parse(data) };
};
const sample = await readFile(new URL("../samples/hync/16-05-2026 PAGI B.xlsx", import.meta.url));

// Only the DOM surface needed to dispatch the real event handlers and
// observe the rendered rejection is simulated.
class Element {
  children = [];
  listeners = new Map();
  classList = { remove() {} };
  appendChild(child) { this.children.push(child); }
  addEventListener(type, listener) { this.listeners.set(type, listener); }
  setAttribute() {}
  set innerHTML(value) { this.children = []; }
  showModal() {
    this.open = true;
    this.activityAtOpen = getActiveOperations();
  }
}

globalThis.HTMLElement = Element;
globalThis.document = { body: new Element(), createElement: () => new Element() };

const { UPLOAD_PROCESSING, CLEANING } = OPERATION;

function mount(onFilesChange) {
  const container = new Element();
  const page = mountImportPage(container, { onFilesChange });
  const [day, night] = container.children[0].children;
  return {
    ...page,
    select(files) {
      const input = day.children[3];
      input.files = files;
      input.listeners.get("change")();
    },
    drop(files, bucket = day) {
      bucket.children[2].listeners.get("drop")({ preventDefault() {}, dataTransfer: { files } });
    },
    night,
  };
}

function file(name = "day.xlsx", bytes = sample, arrayBuffer) {
  return {
    name,
    size: bytes.length,
    arrayBuffer: arrayBuffer || (async () => Uint8Array.from(bytes).buffer),
  };
}

function heldFile(name) {
  const data = Promise.withResolvers();
  const started = Promise.withResolvers();
  const candidate = file(name, sample, () => {
    started.resolve();
    return data.promise;
  });
  return { candidate, started: started.promise, release: () => data.resolve(Uint8Array.from(sample).buffer) };
}

function waitForOperations(expected) {
  const matches = (ops) => ops.join(",") === expected.join(",");
  if (matches(getActiveOperations())) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = subscribeOperations((ops) => {
      if (!matches(ops)) return;
      unsubscribe();
      resolve();
    });
  });
}

async function updateController({ preflight = { ok: true }, beforeActivation } = {}) {
  const active = new FakeWorker("current", "activated");
  const waiting = new FakeWorker("update", "installed", async (message, worker) => {
    switch (message.type) {
      case UPDATE_MESSAGE.GET_VERSION_INFO:
        return { ok: true, version: "1.3.2", cacheRevision: "waiting" };
      case UPDATE_MESSAGE.CHECK_ACTIVATION:
        return preflight;
      case UPDATE_MESSAGE.ACTIVATE:
        await beforeActivation;
        worker.setState("activated");
        return { ok: true };
    }
  });
  const reloads = [];
  const controller = createAppUpdateController({
    container: new FakeContainer(active),
    registrationPromise: Promise.resolve(new FakeRegistration({ active, waiting })),
    getActiveOperations,
    reload: () => reloads.push("reload"),
  });
  await controller.start();
  return { controller, waiting, reloads };
}

const uploadBusy = { ok: false, reason: "busy", busyOperations: [UPLOAD_PROCESSING] };

test("selection registers upload activity before Excel reading", async () => {
  const page = mount();
  const upload = heldFile();
  page.select([upload.candidate]);
  assert.deepEqual(getActiveOperations(), [UPLOAD_PROCESSING]);
  await upload.started;
  assert.deepEqual(page.getDayShiftFiles(), []);
  upload.release();
  await waitForOperations([]);
});

test("successful drop accepts the file and releases upload activity", async () => {
  const changes = [];
  const page = mount((files) => changes.push({ files, activity: getActiveOperations() }));
  const candidate = file();
  page.drop([candidate]);
  await waitForOperations([]);
  assert.deepEqual(page.getDayShiftFiles(), [candidate]);
  assert.deepEqual(changes, [{ files: [{ file: candidate, bucket: "DS", uploadId: "DS-file-1" }], activity: [UPLOAD_PROCESSING] }]);
});

test("same-named, same-size files uploaded separately retain distinct upload IDs", async () => {
  const changes = [];
  const page = mount((files) => changes.push(files));
  const first = file("same.xlsx");
  const second = file("same.xlsx");
  page.select([first]);
  await waitForOperations([]);
  page.select([second]);
  await waitForOperations([]);
  assert.deepEqual(page.getDayShiftFiles(), [first, second]);
  assert.deepEqual(changes.at(-1).map(({ uploadId }) => uploadId), ["DS-file-1", "DS-file-2"]);
});

test("wrong-shift rejection is shown before upload activity is released", async () => {
  const page = mount(() => assert.fail("a rejected upload must not start cleaning"));
  page.drop([file()], page.night);
  await waitForOperations([]);
  assert.deepEqual(page.getNightShiftFiles(), []);
  const dialog = document.body.children.find((el) => el.className?.includes("wrong-bucket-modal"));
  assert.equal(dialog.open, true);
  assert.equal(dialog.children[0].children[0].textContent, "Wrong shift bucket");
  assert.deepEqual(dialog.activityAtOpen, [UPLOAD_PROCESSING]);
});

test("unsupported files are filtered without reading Excel or starting cleaning", async () => {
  const page = mount(() => assert.fail("an unsupported upload must not start cleaning"));
  page.select([file("unsupported.csv", sample, () => assert.fail("unsupported file read"))]);
  assert.deepEqual(getActiveOperations(), [UPLOAD_PROCESSING]);
  await waitForOperations([]);
  assert.deepEqual(page.getDayShiftFiles(), []);
});

test("invalid Excel data follows the existing file-error path and clears both operations", async (ctx) => {
  const log = ctx.mock.method(console, "error", () => {});
  let result;
  const page = mount((files) => { result = runCleaning(files); });
  page.select([file("corrupt.xlsx", sample.subarray(0, 8))]);
  await waitForOperations([]);
  assert.equal(log.mock.callCount(), 1);
  assert.deepEqual((await result).groups, []);
  assert.equal((await result).fileErrors[0].fileName, "corrupt.xlsx");
});

test("unexpected file read errors release upload activity", async (ctx) => {
  const log = ctx.mock.method(console, "error", () => {});
  const page = mount();
  const error = new Error("read interrupted");
  const candidate = file("read-error.xlsx", sample, async () => { throw error; });
  page.drop([candidate]);
  await waitForOperations([]);
  assert.equal(log.mock.calls[0].arguments[1], error);
  assert.deepEqual(page.getDayShiftFiles(), [candidate]);
});

test("one batch remains tracked across multiple workbook reads and emits one import", async () => {
  const changes = [];
  const page = mount((files) => changes.push(files));
  const first = heldFile("first.xlsx");
  const second = heldFile("second.xlsm");
  page.select([first.candidate, second.candidate]);
  first.release();
  await second.started;
  assert.deepEqual(getActiveOperations(), [UPLOAD_PROCESSING]);
  assert.deepEqual(changes, []);
  second.release();
  await waitForOperations([]);
  assert.deepEqual(changes, [[{ file: first.candidate, bucket: "DS", uploadId: "DS-file-1" },
    { file: second.candidate, bucket: "DS", uploadId: "DS-file-2" }]]);
});

test("a completed drop cannot clear another concurrent upload", async () => {
  const firstAccepted = Promise.withResolvers();
  const page = mount(firstAccepted.resolve);
  const first = heldFile("first.xlsx");
  const second = heldFile("second.xlsx");
  page.select([first.candidate]);
  page.drop([second.candidate], page.night);
  await second.started;
  const batchEnded = new Promise((resolve) => {
    const unsubscribe = subscribeOperations((ops) => {
      unsubscribe();
      resolve(ops);
    });
  });
  first.release();
  await firstAccepted.promise;
  assert.deepEqual(await batchEnded, [UPLOAD_PROCESSING]);
  assert.deepEqual(getActiveOperations(), [UPLOAD_PROCESSING]);
  second.release();
  await waitForOperations([]);
});

test("update refuses a pending upload before opening confirmation", async () => {
  const { controller, waiting } = await updateController();
  const upload = heldFile();
  mount().select([upload.candidate]);
  assert.deepEqual(await controller.prepareActivation(), uploadBusy);
  assert.equal(controller.getState().confirmMode, null);
  assert.equal(waiting.received.some(({ type }) => type === UPDATE_MESSAGE.ACTIVATE), false);
  upload.release();
  await waitForOperations([]);
});

test("upload starting during worker preflight still blocks the confirmation", async () => {
  const preflight = Promise.withResolvers();
  const { controller } = await updateController({ preflight: preflight.promise });
  const prepare = controller.prepareActivation();
  const upload = heldFile();
  mount().select([upload.candidate]);
  preflight.resolve({ ok: true });
  assert.deepEqual(await prepare, uploadBusy);
  assert.equal(controller.getState().confirmMode, null);
  upload.release();
  await waitForOperations([]);
});

test("upload starting after confirmation opens blocks the confirmed activation", async () => {
  const { controller, waiting, reloads } = await updateController();
  assert.equal((await controller.prepareActivation()).ok, true);
  const upload = heldFile();
  mount().select([upload.candidate]);
  assert.deepEqual(await controller.confirmActivation(), uploadBusy);
  assert.equal(controller.getState().confirmMode, null);
  assert.equal(waiting.received.some(({ type }) => type === UPDATE_MESSAGE.ACTIVATE), false);
  assert.deepEqual(reloads, []);
  upload.release();
  await waitForOperations([]);
});

test("upload starting after the activation request defers reload until a new confirmation", async () => {
  const activation = Promise.withResolvers();
  const { controller, waiting, reloads } = await updateController({ beforeActivation: activation.promise });
  assert.equal((await controller.prepareActivation()).ok, true);
  const confirm = controller.confirmActivation();
  assert.equal(waiting.received.some(({ type }) => type === UPDATE_MESSAGE.ACTIVATE), true);
  const upload = heldFile();
  mount().select([upload.candidate]);
  activation.resolve();
  assert.deepEqual(await confirm, uploadBusy);
  assert.equal(controller.getState().activation, "activatedPendingReload");
  assert.deepEqual(reloads, []);
  upload.release();
  await waitForOperations([]);
  assert.deepEqual(reloads, []);
  assert.deepEqual(await controller.prepareActivation(), { ok: true, mode: "reload" });
  assert.deepEqual(await controller.confirmActivation(), { ok: true });
  assert.deepEqual(reloads, ["reload"]);
});

test("upload hands off to real cleaning without an idle gap, then the update can activate", async () => {
  const { controller, waiting, reloads } = await updateController();
  const reads = [Promise.withResolvers(), Promise.withResolvers()];
  const candidate = file("handoff.xlsx", sample, () => reads.shift().promise);
  const [validationRead, cleaningRead] = reads;
  let result;
  const page = mount((files) => { result = runCleaning(files); });
  const activity = [];
  const unsubscribe = subscribeOperations((ops) => activity.push(ops));
  page.select([candidate]);
  validationRead.resolve(Uint8Array.from(sample).buffer);
  await waitForOperations([CLEANING]);
  const refusal = await controller.prepareActivation();
  assert.deepEqual(refusal.busyOperations, [CLEANING]);
  cleaningRead.resolve(Uint8Array.from(sample).buffer);
  await waitForOperations([]);
  unsubscribe();
  assert.deepEqual(activity, [[UPLOAD_PROCESSING], [UPLOAD_PROCESSING, CLEANING], [CLEANING], []]);
  assert.equal((await result).groups[0].rows.length, 337);
  assert.equal((await controller.prepareActivation()).ok, true);
  assert.deepEqual(await controller.confirmActivation(), { ok: true });
  assert.equal(waiting.received.filter(({ type }) => type === UPDATE_MESSAGE.ACTIVATE).length, 1);
  assert.deepEqual(reloads, ["reload"]);
});
