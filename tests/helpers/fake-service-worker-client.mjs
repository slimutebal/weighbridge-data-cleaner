// Minimal page-side fakes for ServiceWorker / ServiceWorkerRegistration /
// ServiceWorkerContainer, used to drive js/core/app-update.js in Node.
// Replies travel over the REAL MessageChannel port the controller passes,
// exactly like a browser worker answering on event.ports[0].
//
// Test-only. Nothing here is precached or shipped.

export class FakeWorker extends EventTarget {
  constructor(name, state = "installing", responder = null) {
    super();
    this.name = name;
    this.state = state;
    this.scriptURL = "http://localhost:5500/wb/service-worker.js";
    this.received = [];
    // responder(message) → reply object, or undefined for "never answers".
    this.responder = responder;
  }

  postMessage(message, transfer = []) {
    this.received.push(message);
    const port = transfer[0];
    if (!this.responder || !port) return;
    Promise.resolve(this.responder(message, this)).then((reply) => {
      if (reply !== undefined) port.postMessage(reply);
    });
  }

  setState(state) {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}

export class FakeRegistration extends EventTarget {
  constructor({ active = null, waiting = null, installing = null } = {}) {
    super();
    this.active = active;
    this.waiting = waiting;
    this.installing = installing;
    this.scope = "http://localhost:5500/wb/";
    this.updateCalls = 0;
    this.updateImpl = async () => this;
  }

  update() {
    this.updateCalls += 1;
    return this.updateImpl();
  }

  // Simulates the browser starting a new install (updatefound).
  startInstall(worker) {
    this.installing = worker;
    this.dispatchEvent(new Event("updatefound"));
  }

  // installing → installed (waiting) on a successful atomic precache.
  finishInstall(worker) {
    const previousWaiting = this.waiting;
    this.installing = null;
    this.waiting = worker;
    worker.setState("installed");
    if (previousWaiting && previousWaiting !== worker) previousWaiting.setState("redundant");
  }

  // installing → redundant on a failed precache.
  failInstall(worker) {
    this.installing = null;
    worker.setState("redundant");
  }

  // waiting → active (what skipWaiting/natural activation does).
  activateWaiting(container) {
    const worker = this.waiting;
    const previous = this.active;
    this.waiting = null;
    this.active = worker;
    worker.setState("activating");
    if (previous) previous.setState("redundant");
    if (container && container.controller) {
      container.controller = worker;
      container.dispatchEvent(new Event("controllerchange"));
    }
    worker.setState("activated");
  }
}

export class FakeContainer extends EventTarget {
  constructor(controller = null) {
    super();
    this.controller = controller;
    this.startMessagesCalls = 0;
  }

  startMessages() {
    this.startMessagesCalls += 1;
  }
}

export function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    clear: () => {
      throw new Error("storage.clear() must never be called by the update flow");
    },
  };
}

export const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
