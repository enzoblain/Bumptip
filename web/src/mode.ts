import {
  NPM_DEPLOYMENT,
  TEST_DEPLOYMENT,
  type Deployment,
} from "../../cli/src/core/deployments.ts";
import { Escrow } from "../../cli/src/core/escrow.ts";
import { CLAIM_TAG } from "../../cli/src/core/claim-version.ts";
import { fetchLatest, fetchTaggedClaim, NPM_REGISTRY } from "../../cli/src/core/registry.ts";
import { findAuthorPage } from "./author-page.ts";

/** A package that anyone can install. */
export interface PublicPackage {
  /** Where its author can be written to, or null when npm gives no link that can be shown. */
  authorPage: string | null;
}

/** A contract and where its packages are published: never mixed. */
export interface Mode {
  testData: boolean;
  deployment: Deployment;
  escrow: Escrow;
  /** A `package.json` to try the app with. */
  sample: string;
  /** Returns null when npm has no public package with this name. */
  findPackage(name: string): Promise<PublicPackage | null>;
  /** Finds the published claim that the CLI's tag points to. Always null for test data. */
  findClaim(name: string): ReturnType<typeof fetchTaggedClaim>;
}

/** The default: npm, and the contract that holds npm's key. */
export const REAL: Mode = {
  testData: false,
  deployment: NPM_DEPLOYMENT,
  escrow: new Escrow(NPM_DEPLOYMENT.contractId),
  sample: JSON.stringify(
    {
      name: "sample-app",
      private: true,
      dependencies: {
        express: "^5.3.0",
        react: "^19.3.0",
        "@babel/core": "^8.1.0",
        "@bumptip-sample/private-ui": "^2.0.0",
        "shared-config": "workspace:*",
        "patched-parser": "github:sample/patched-parser",
      },
      devDependencies: { typescript: "^7.1.0" },
    },
    null,
    2,
  ),
  findPackage: async (name) => {
    const latest = await fetchLatest(NPM_REGISTRY, name);
    return latest && { authorPage: findAuthorPage(latest) };
  },
  findClaim: (name) => fetchTaggedClaim(NPM_REGISTRY, name, CLAIM_TAG),
};

/** TEST DATA: the contract that trusts a fake key. Its registry is a file on the tester's computer. */
export const TEST: Mode = {
  testData: true,
  deployment: TEST_DEPLOYMENT,
  escrow: new Escrow(TEST_DEPLOYMENT.contractId),
  sample: JSON.stringify(
    { name: "test-data-app", private: true, dependencies: { "bumptip-example": "^1.0.0" } },
    null,
    2,
  ),
  findPackage: async () => ({ authorPage: null }),
  findClaim: async () => null,
};
