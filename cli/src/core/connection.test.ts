import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { ACCOUNT, READY, startStellarServer } from "../../test/stellar-server.ts";
import { Connection } from "./connection.ts";
import { ConnectionError } from "./user-error.ts";

test("gives up on a server that takes the request and never answers", async (t) => {
  const silent = createServer(() => {});
  await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
  // Without a limit, this ends the request instead, and the test sees that it took too long.
  const late = setTimeout(() => silent.closeAllConnections(), 5000);
  t.after(() => {
    clearTimeout(late);
    silent.closeAllConnections();
    silent.close();
  });
  const { port } = silent.address() as AddressInfo;
  const started = performance.now();
  await assert.rejects(new Connection(`http://127.0.0.1:${port}/secret-access-key`, 200).findAccount(ACCOUNT), (error) => {
    assert.ok(error instanceof ConnectionError);
    assert.match(error.message, /^Could not get an answer from the Stellar server 127\.0\.0\.1:\d+\. It may be busy or down/);
    assert.doesNotMatch(error.message, /secret-access-key/);
    return true;
  });
  assert.ok(performance.now() - started < 4000);
});

test("gives a server 30 seconds for each answer", async (t) => {
  const { url } = await startStellarServer(t, READY);
  const limits = t.mock.method(AbortSignal, "timeout").mock;
  await new Connection(url).findAccount(ACCOUNT);
  // The network's name, then the account.
  assert.deepEqual(limits.calls.map((call) => call.arguments), [[30_000], [30_000]]);
});
