/** Stands in for friendbot and the Stellar server, for the code that creates an account. */
import type { TestContext } from "node:test";
import { NETWORK } from "../../cli/src/core/deployments.ts";
import { READY } from "../../cli/test/stellar-server.ts";

/**
 * Answers in place of both.
 *
 * @param friendbot - whether it funds the account it is asked for.
 * @param exists - whether the network shows the account.
 * @returns the addresses that friendbot was asked for.
 */
export function stubTestnet(t: TestContext, friendbot: boolean, exists: boolean): string[] {
  const asked: string[] = [];
  const answers: Record<string, unknown> = {
    getNetwork: { passphrase: NETWORK.passphrase },
    getLedgerEntries: exists ? READY.getLedgerEntries : { entries: [], latestLedger: 1 },
  };
  t.mock.method(globalThis, "fetch", async (url: string | URL, init?: RequestInit) => {
    const { host, searchParams } = new URL(url);
    if (host === "friendbot.stellar.org") {
      asked.push(searchParams.get("addr")!);
      return new Response("{}", { status: friendbot ? 200 : 429 });
    }
    const { id, method } = (await new Response(init!.body).json()) as { id: number; method: string };
    return Response.json({ jsonrpc: "2.0", id, result: answers[method] });
  });
  return asked;
}
