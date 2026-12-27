import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import npm from "../../../contracts/npm-signature.json" with { type: "json" };
import {
  fetchLatest,
  fetchPackage,
  fetchRegistryKeys,
  fetchTaggedClaim,
  fetchTarballIntegrity,
  integrityOf,
  listClaims,
  NPM_REGISTRY,
  readPackage,
  readVersion,
  type Registry,
} from "./registry.ts";
import { utf8 } from "./bytes.ts";
import { UserError } from "./user-error.ts";

const { published: EXPRESS } = npm;
const { name, version, integrity, tarball, signatures, publishedAt } = EXPRESS;
const URL_BASE = "https://registry.npmjs.org";

function document(dist: object = {}, manifest: object = {}) {
  return {
    name,
    "dist-tags": { latest: version },
    time: { created: publishedAt, [version]: publishedAt },
    versions: {
      [version]: { name, version, dist: { integrity, tarball, signatures, ...dist }, ...manifest },
    },
  };
}

function registry(respond: (url: string) => Response | Promise<Response>): Registry {
  return { url: URL_BASE, fetch: async (url) => respond(url) };
}

test("reads a published version", async () => {
  const urls: string[] = [];
  const found = await fetchPackage(
    registry((url) => {
      urls.push(url);
      return Response.json(document());
    }),
    name,
  );
  assert.deepEqual(readVersion(found!, version), {
    name,
    version,
    integrity,
    tarball,
    publishedAt,
    signatures,
  });
  assert.equal(readVersion(found!, "9.9.9"), null);
  assert.equal(readVersion(found!, "constructor"), null);
  assert.deepEqual(urls, [`${URL_BASE}/express`]);
});

test("escapes a scoped name and reports a missing package", async () => {
  let requested = "";
  const missing = registry((url) => {
    requested = url;
    return new Response("{}", { status: 404 });
  });
  assert.equal(await fetchPackage(missing, "@babel/core"), null);
  assert.equal(requested, `${URL_BASE}/%40babel%2Fcore`);
});

test("refuses answers about something else or without the expected form", () => {
  for (const body of [null, [], "text", {}, { ...document(), name: "other" }, { name, versions: [] }]) {
    assert.throws(() => readPackage(name, body), UserError);
  }
  for (const [dist, manifest] of [
    [{}, { name: "other" }],
    [{}, { version: "5.3.1" }],
    [{}, { dist: null }],
    [{ tarball: 3 }],
    [{ signatures: "none" }],
    [{ integrity: undefined }],
    [{ integrity: "sha1-abc=" }],
    [{ integrity: `${integrity} ${integrity}` }],
  ] as [object, object?][]) {
    assert.throws(() => readVersion(readPackage(name, document(dist, manifest)), version), UserError);
  }
  const undated = { ...document(), time: {} };
  assert.throws(() => readVersion(readPackage(name, undated), version), UserError);
});

test("drops tags and signatures that could not be printed or used", () => {
  const hostile = {
    ...document({ signatures: [null, { keyid: "\u001b[2J", sig: "AA==" }, { keyid: 1 }] }),
    "dist-tags": { latest: "\u001b[31mfake", next: 4, stellar: version },
  };
  const found = readPackage(name, hostile);
  assert.deepEqual(found.distTags, { stellar: version });
  assert.deepEqual(readVersion(found, version)!.signatures, []);
});

test("keeps only the P-256 keys that are well formed", async () => {
  const { registryKey } = npm;
  const key = { ...registryKey, keytype: "ecdsa-sha2-nistp256" };
  const keys = [key, { ...key, keytype: "rsa" }, { ...key, expires: "soon" }, { ...key, key: 1 }, null];
  assert.deepEqual(await fetchRegistryKeys(registry(() => Response.json({ keys }))), [key]);
  await assert.rejects(fetchRegistryKeys(registry(() => Response.json({}))), UserError);
});

test("explains a registry that fails", async () => {
  const failing: (() => Response)[] = [
    () => new Response("", { status: 503 }),
    () => new Response("<html>"),
    () => {
      throw new TypeError("fetch failed");
    },
  ];
  for (const respond of failing) {
    await assert.rejects(fetchPackage(registry(respond), name), UserError);
  }
});

test("follows no redirection: the registry must answer itself", async (t) => {
  const asked: string[] = [];
  const server = createServer(({ url = "" }, response) => {
    asked.push(url);
    if (url === "/express") response.writeHead(302, { location: "/elsewhere" }).end();
    else response.end(JSON.stringify(document()));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await assert.rejects(fetchPackage({ ...NPM_REGISTRY, url }, name), /Could not read/);
  assert.deepEqual(asked, ["/express"]);
});

test("stops an answer that is too large, without waiting for its end", async () => {
  const chunk = new Uint8Array(64 * 1024 * 1024);
  let sent = 0;
  let stopped = false;
  // Never ends by itself: only the limit can stop it. The fifth chunk is over it.
  const endless = new ReadableStream({
    pull(controller) {
      controller.enqueue(chunk);
      if (++sent > 8) controller.error(new Error("the limit did not stop it"));
    },
    cancel() {
      stopped = true;
    },
  });
  await assert.rejects(fetchPackage(registry(() => new Response(endless)), name), /more than 256 MB/);
  assert.ok(stopped);
});

test("computes a tarball's integrity, and only fetches it from the registry", async () => {
  const file = utf8("contents");
  const serving = registry(() => new Response(file));
  assert.equal(await fetchTarballIntegrity(serving, EXPRESS), await integrityOf(file));
  for (const elsewhere of ["https://evil.example/x.tgz", "file:///etc/passwd", "http://registry.npmjs.org/x", "x"]) {
    await assert.rejects(
      fetchTarballIntegrity(serving, { ...EXPRESS, tarball: elsewhere }),
      /outside/,
    );
  }
});

test("lists claims by number, not by text", () => {
  const address = "GBRWJBMGRFY6VRNMUM6EUDQYACUKCHMYBPHQ4N3WWMIAFYWF3OI3F3ZS";
  const versions = Object.fromEntries(
    ["1.0.0", `0.0.0-stellar.9.${address}`, `0.0.0-stellar.10.${address}`].map((key) => [key, {}]),
  );
  const claims = listClaims(readPackage(name, { name, versions }));
  assert.deepEqual(claims.map(({ sequence }) => sequence), [10, 9]);
});

test("reads the claim a tag points to, without the whole package", async () => {
  const address = "GCNFCPPYG6AGS2XZTKUXC2LHQN2TV2AXGD6ZIWIK7NG7Z63SZ6Z6PXJ6";
  const claimVersion = `0.0.0-stellar.3.${address}`;
  const manifest = { name, version: claimVersion, dist: { integrity, tarball, signatures } };
  let requested = "";
  const answer = (body: unknown, status = 200) =>
    registry((url) => {
      requested = url;
      return Response.json(body, { status });
    });
  assert.deepEqual(await fetchTaggedClaim(answer(manifest), name, "stellar"), {
    claim: { sequence: 3, address, version: claimVersion },
    manifest: { name, version: claimVersion, integrity, tarball, signatures },
  });
  assert.equal(requested, `${URL_BASE}/express/stellar`);
  assert.equal(await fetchTaggedClaim(answer("version not found", 404), name, "stellar"), null);
  assert.equal(await fetchTaggedClaim(answer({ ...manifest, version }), name, "stellar"), null);
  for (const body of [[], {}, { ...manifest, name: "other" }]) {
    await assert.rejects(fetchTaggedClaim(answer(body), name, "stellar"), UserError);
  }
});

test("reads the latest version as it was published, and tells a missing package from a bad answer", async () => {
  let requested = "";
  const answer = (body: unknown, status = 200) =>
    registry((url) => {
      requested = url;
      return Response.json(body, { status });
    });
  const manifest = { name: "@scope/name", bugs: { url: "https://github.com/scope/name/issues" } };
  assert.deepEqual(await fetchLatest(answer(manifest), "@scope/name"), manifest);
  assert.equal(requested, `${URL_BASE}/%40scope%2Fname/latest`);
  assert.equal(await fetchLatest(answer("not found", 404), name), null);
  await assert.rejects(fetchLatest(answer([]), name), UserError);
});

test("never takes an answer from the browser's cache without asking the registry", async () => {
  const modes: unknown[] = [];
  const asked: Registry = {
    url: URL_BASE,
    fetch: async (_url, init) => {
      modes.push(init?.cache);
      return Response.json(document());
    },
  };
  await fetchPackage(asked, name);
  await fetchLatest(asked, name);
  assert.deepEqual(modes, ["no-cache", "no-cache"]);
});

test("gives the registry 2 minutes for each answer", async (t) => {
  const limits = t.mock.method(AbortSignal, "timeout").mock;
  await fetchLatest(registry(() => Response.json({})), name);
  assert.deepEqual(limits.calls.map((call) => call.arguments), [[120_000]]);
});
