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

/** In stroops: what the network has an account keep for each entry it pays for. */
const BASE_RESERVE = 5_000_000n;

/**
 * Returns the XLM that an account can spend, fees included, in stroops: not
 * its reserve, nor what its offers may sell. Negative when it has less than those.
 */
export function spendableXlm({ balance, numSubEntries, ext }: xdr.AccountEntry): bigint {
  const v1 = ext.type === "v1" ? ext.v1 : null;
  const sponsorship = v1?.ext.type === "v2" ? v1.ext.v2 : null;
  // An account counts for two entries. For a sponsored one, the sponsor keeps the reserve.
  const entries = 2 + numSubEntries + (sponsorship?.numSponsoring ?? 0) - (sponsorship?.numSponsored ?? 0);
  return balance - BigInt(entries) * BASE_RESERVE - (v1?.liabilities.selling ?? 0n);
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
