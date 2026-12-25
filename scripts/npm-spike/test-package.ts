import { CLAIM_TAG } from "../../cli/src/core/claim-version.ts";

/** Identity of the package published to test the claim format on the real npm registry. */
export const TEST_PACKAGE = {
  name: "bumptip-registry-test",
  /** Throwaway testnet account; its secret stays outside the repository. */
  address: "GDDYGAQKTKCUXBC6JWHA3K3H7GA24ONDJEW4HVUCZGARO7A5LVORJTPR",
  /** Claim number: npm never lets a version be published twice, so raise it to publish again. */
  sequence: 1,
  /** Claims go under their own tag so that `npm install <name>` keeps resolving to `latest`. */
  tag: CLAIM_TAG,
} as const;
