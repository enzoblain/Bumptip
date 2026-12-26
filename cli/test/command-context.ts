/** What the tests of the commands share: a package, its claims, and a stand-in for the contract. */
import examples from "../../contracts/claims.json" with { type: "json" };
import { answer, emptyRegistry, publish, type Answers } from "../test-registry/registry.ts";
import type { Context } from "../src/commands/context.ts";
import { fromHex } from "../src/core/bytes.ts";
import type { ClaimProof, StandingClaim } from "../src/core/contract-values.ts";
import { TEST_DEPLOYMENT, TOKENS } from "../src/core/deployments.ts";
import { TEST } from "../src/mode.ts";

export const NAME = "@bumptip/example";
export const [ALICE, BOB] = [examples.claims[0]!.payout, examples.claims[1]!.payout];
export const tarball = Buffer.from("contents");

export const version = (sequence: number, address: string) => `0.0.0-stellar.${sequence}.${address}`;

/** A registry where the package has a normal version and the given claims. */
export function registryWith(...claims: string[]): Answers {
  const first = publish(emptyRegistry(), { name: NAME, version: "1.0.0", tag: "latest", tarball });
  return claims.reduce(
    (answers, version) => publish(answers, { name: NAME, version, tag: "stellar", tarball }),
    first,
  );
}

/** A command's context where nothing reaches the outside, and what the command did with it. */
export function setUp(answers: Answers, standing: StandingClaim | null = null, waiting = 0n) {
  const lines: string[] = [];
  const submitted: ClaimProof[] = [];
  const released: string[] = [];
  const context: Context = {
    mode: { ...TEST, registry: { ...TEST.registry, fetch: async (url) => answer(answers, url) } },
    escrow: {
      npmKey: async () => fromHex(TEST_DEPLOYMENT.registryPublicKey),
      getClaim: async () => standing,
      balance: async (_name, token) => (token === TOKENS[0]!.contractId ? waiting : 0n),
      accountExists: async () => true,
      ledgerTime: async () => Math.floor(Date.now() / 1000),
      claim: async (_signer, proof) => {
        submitted.push(proof);
        return { hash: "hash", value: { sequence: 1, payout: ALICE, releaseAt: 4_000_000_000 } };
      },
      release: async (_signer, _name, token) => {
        released.push(token);
        return { hash: "hash", value: waiting };
      },
    },
    loadSigner: async () => ({ address: ALICE, sign: async (envelope) => envelope }),
    print: (line) => lines.push(line),
  };
  return { context, submitted, released, output: () => lines.join("\n") };
}
