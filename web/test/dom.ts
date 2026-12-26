/** Gives the tests of a file a browser page. Import it before anything that reads the page. */
import { Window } from "happy-dom";
import { createLocks } from "./locks.ts";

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

Object.defineProperty(globalThis, "navigator", { value: { locks: createLocks() }, configurable: true });
