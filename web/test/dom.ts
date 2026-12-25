/** Gives the tests of a file a browser page. Import it before anything that reads the page. */
import { Window } from "happy-dom";

const page = new Window({ url: "https://bumptip.test/", width: 1280, height: 800 });
const names = [
  "document",
  "Element",
  "Event",
  "HTMLElement",
  "Node",
  "MutationObserver",
  "StorageEvent",
  "File",
  "getComputedStyle",
  "location",
  "localStorage",
  "sessionStorage",
] as const;
for (const name of names) {
  Object.defineProperty(globalThis, name, { value: page[name], configurable: true, writable: true });
}
Object.assign(globalThis, {
  window: page,
  addEventListener: page.addEventListener.bind(page),
  removeEventListener: page.removeEventListener.bind(page),
  dispatchEvent: page.dispatchEvent.bind(page),
  scrollTo: () => {},
});

/** The browser's locks, which Node 22 does not have. Only `ifAvailable` requests, as the app makes. */
const held = new Set<string>();
const locks = {
  async request(name: string, _options: LockOptions, run: (lock: Lock | null) => unknown) {
    if (held.has(name)) return run(null);
    held.add(name);
    try {
      return await run({ name, mode: "exclusive" });
    } finally {
      held.delete(name);
    }
  },
};
Object.defineProperty(globalThis, "navigator", { value: { locks }, configurable: true });
