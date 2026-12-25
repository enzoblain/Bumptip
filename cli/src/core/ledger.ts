import { Account, Keypair, xdr } from "@stellar/stellar-sdk/base";
import type { Server } from "@stellar/stellar-sdk/rpc";

/**
 * Reads an account; returns null only when the server answered that it does
 * not exist. The SDK's `getAccount` says "not found" for any failure, a busy
 * server or a lost connection included.
 *
 * @throws whatever stopped the request, when no answer came.
 */
export async function readAccount(server: Server, address: string): Promise<Account | null> {
  const accountId = Keypair.fromPublicKey(address).xdrPublicKey();
  const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId }));
  const [entry] = (await server.getLedgerEntries(key)).entries;
  if (!entry) return null;
  if (entry.val.type !== "account") throw new Error("The server answered with something else than an account");
  return new Account(address, entry.val.account.seqNum.toString());
}

/**
 * Reads when the last ledger closed, in Unix seconds: the network's own clock.
 *
 * Asks for a transaction that cannot exist, because that short answer carries
 * the time, while `getLatestLedger` comes with the whole ledger, about 400 kB.
 */
export async function readLedgerTime(server: Server): Promise<number> {
  const { latestLedgerCloseTime } = await server.getTransaction("0".repeat(64));
  return Number(latestLedgerCloseTime);
}

/**
 * Tells whether a failed request was turned away for coming too often (429),
 * before the server looked at it. Any other failure may hide a request that
 * was taken: only its answer was lost.
 */
export function wasTurnedAway(error: unknown): boolean {
  return (error as { response?: { status?: unknown } } | null)?.response?.status === 429;
}
