// Executes the REAL service-worker.js source inside a node:vm context with
// small, explicit fakes for the ServiceWorkerGlobalScope APIs it uses
// (caches, clients, registration, skipWaiting, fetch, Request, Date). Lets
// the v1.3.2 update tests drive install/activate/message/fetch events and
// observe actual worker behavior instead of grepping its source.
//
// Worker termination/restart is simulated by calling loadServiceWorker()
// again with the SAME `caches`, `clientsState`, and `clock` objects and
// WITHOUT dispatching install/activate again: in-memory worker state is
// lost, Cache Storage persists — exactly like a browser restarting an
// idle-terminated worker.
//
// Test-only. Nothing here is precached or shipped.

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { repoRootPath } from "./repo-root.mjs";

const swSource = fs.readFileSync(path.join(repoRootPath, "service-worker.js"), "utf8");
const SHELL_CACHE_PREFIX = "weighbridge-cleaner-shell-";

export function createFakeCacheStorage() {
  const stores = new Map(); // name -> Map(url -> body string)
  const log = [];
  function makeCache(name) {
    const entries = stores.get(name);
    return {
      async match(key) {
        const url = typeof key === "string" ? key : key.url;
        log.push({ op: "match", cache: name, url });
        return entries.has(url) ? new Response(entries.get(url)) : undefined;
      },
      async addAll(requests) {
        log.push({ op: "addAll", cache: name, requests });
        // All-or-nothing, like the real Cache.addAll().
        const fetched = [];
        for (const entry of requests) {
          // Legacy workers pass relative URL strings; resolve like a browser.
          const request = typeof entry === "string" ? new Request(new URL(entry, stores.scope).href) : entry;
          const response = await stores.fetchImpl(request);
          if (!response || !response.ok) throw new TypeError(`addAll failed for ${request.url}`);
          fetched.push([request.url, await response.text()]);
        }
        fetched.forEach(([url, body]) => entries.set(url, body));
      },
      // Only lifecycle metadata may be written outside install: a put into
      // an app-shell revision cache is always a test failure.
      async put(key, response) {
        const url = typeof key === "string" ? key : key.url;
        if (name.startsWith(SHELL_CACHE_PREFIX)) {
          throw new Error(`cache.put into app-shell cache ${name} is forbidden (${url})`);
        }
        // putHook may throw (write failure) or return "drop" (a write that
        // resolves but is not actually stored).
        const outcome = stores.putHook ? await stores.putHook(name, url) : undefined;
        log.push({ op: "put", cache: name, url });
        if (outcome === "drop") return;
        entries.set(url, await response.text());
      },
      async delete(key) {
        const url = typeof key === "string" ? key : key.url;
        log.push({ op: "deleteEntry", cache: name, url });
        return entries.delete(url);
      },
      async keys() {
        return [...entries.keys()].map((url) => ({ url }));
      },
      async add() {
        throw new Error("cache.add must never be called by service-worker.js");
      },
    };
  }
  return {
    stores,
    log,
    async open(name) {
      log.push({ op: "open", cache: name });
      if (!stores.has(name)) stores.set(name, new Map());
      return makeCache(name);
    },
    async has(name) {
      return stores.has(name);
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      log.push({ op: "delete", cache: name });
      return stores.delete(name);
    },
    async match() {
      throw new Error("global caches.match must never be called by service-worker.js");
    },
  };
}

export function fakeWindowClient(id, url) {
  const messages = [];
  return { id, url, type: "window", messages, postMessage: (msg) => messages.push(msg) };
}

export function createClock(start = 1_800_000_000_000) {
  return { now: start };
}

// origin/scope: e.g. "http://localhost:5500/wb/" to prove subdirectory
// hosting works. `caches` may be shared between loaded revisions to
// simulate Revision A → Revision B on one origin; pass the same
// `clientsState` and `clock` to a re-created worker to simulate a restart.
export function loadServiceWorker({
  scope = "http://localhost:5500/wb/",
  caches = createFakeCacheStorage(),
  fetchImpl = async () => new Response("asset"),
  windows = [],
  clientsState = null,
  clock = createClock(),
  ownState = "installed",
  registration = null,
  source = swSource,
} = {}) {
  const listeners = {};
  const skipWaitingCalls = [];
  const sharedClients = clientsState || { windows };
  caches.stores.fetchImpl = fetchImpl;
  caches.stores.scope = scope;
  const registrationState = registration || { installing: null, waiting: null };

  class SandboxRequest extends Request {
    constructor(input, init) {
      super(typeof input === "string" ? new URL(input, scope).href : input, init);
    }
  }
  class SandboxDate extends Date {
    static now() {
      return clock.now;
    }
  }

  const sandbox = {
    console,
    URL,
    Response,
    Request: SandboxRequest,
    Date: SandboxDate,
    Promise,
    Set,
    Map,
    JSON,
    caches,
    fetch: (request) => fetchImpl(request),
    location: new URL("service-worker.js", scope),
    registration: {
      scope,
      get installing() {
        return registrationState.installing;
      },
      get waiting() {
        return registrationState.waiting;
      },
    },
    serviceWorker: ownState === null ? undefined : { state: ownState },
    clients: {
      async matchAll(options) {
        assertMatchAllOptions(options);
        return sharedClients.windows.slice();
      },
    },
    async skipWaiting() {
      skipWaitingCalls.push(clock.now);
    },
    addEventListener(type, fn) {
      (listeners[type] ||= []).push(fn);
    },
  };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "service-worker.js" });

  function dispatch(type, event) {
    (listeners[type] || []).forEach((fn) => fn(event));
    return event;
  }

  return {
    sandbox,
    caches,
    clock,
    clientsState: sharedClients,
    registrationState,
    skipWaitingCalls,
    listeners,
    setOwnState(state) {
      sandbox.serviceWorker = { state };
    },
    async install() {
      const pending = [];
      dispatch("install", { waitUntil: (p) => pending.push(p) });
      await Promise.all(pending);
    },
    async activate() {
      const pending = [];
      dispatch("activate", { waitUntil: (p) => pending.push(p) });
      await Promise.all(pending);
    },
    // Sends one message with a reply port, returns the worker's reply (or
    // undefined if it never replied).
    async message(data, source) {
      const replies = [];
      const pending = [];
      dispatch("message", {
        data,
        source,
        ports: [{ postMessage: (msg) => replies.push(msg) }],
        waitUntil: (p) => pending.push(p),
      });
      await Promise.all(pending);
      return replies[0];
    },
    // Returns { intercepted, response, body, isError } for one fetch event.
    // `resultingClientId` is the id of the page a navigation creates.
    async fetch({ url, mode = "no-cors", method = "GET", clientId = "", resultingClientId = "" }) {
      let responsePromise = null;
      const pending = [];
      dispatch("fetch", {
        request: { url: new URL(url, scope).href, mode, method },
        clientId,
        resultingClientId,
        respondWith: (p) => {
          responsePromise = p;
        },
        waitUntil: (p) => pending.push(p),
      });
      if (!responsePromise) return { intercepted: false };
      const response = await responsePromise;
      await Promise.all(pending);
      const isError = response.type === "error";
      return { intercepted: true, response, isError, status: response.status, body: isError ? null : await response.text() };
    },
  };
}

function assertMatchAllOptions(options) {
  if (!options || options.type !== "window" || options.includeUncontrolled !== true) {
    throw new Error("clients.matchAll must be called with { type: 'window', includeUncontrolled: true }");
  }
}

export { swSource };
