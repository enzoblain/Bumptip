/**
 * TEST DATA: loaded before a script, stands in for friendbot and npm. The
 * registry lists one version, signed with the fake key of cli/test-registry.
 * Only the fake Stellar server of the test can be reached besides them.
 * With `ALTERED_TARBALL`, npm serves another file than the one it signed.
 */
import { NPM_REGISTRY } from "../../cli/src/core/registry.ts";
import { answer, emptyRegistry, publish, TEST_REGISTRY } from "../../cli/test-registry/registry.ts";

const version = { name: "express", version: "5.3.0", tag: "latest", tarball: Buffer.from("TEST DATA") };
// The addresses of the files must be npm's too: the CLI refuses any other.
const answers = JSON.parse(
  JSON.stringify(publish(emptyRegistry(), version)).replaceAll(TEST_REGISTRY.url, NPM_REGISTRY.url),
) as ReturnType<typeof emptyRegistry>;

const reachServer = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === "127.0.0.1") return reachServer(input, init);
  if (url.hostname === "friendbot.stellar.org") return new Response("{}");
  if (process.env["ALTERED_TARBALL"] && url.pathname.endsWith(".tgz")) return new Response("Altered");
  if (url.origin === NPM_REGISTRY.url) return answer(answers, url.href);
  throw new Error(`A test asked for ${url.href}`);
};
