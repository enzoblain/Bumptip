import {
  NPM_DEPLOYMENT,
  TEST_DEPLOYMENT,
  type Deployment,
} from "../../cli/src/core/deployments.ts";
import { Escrow } from "../../cli/src/core/escrow.ts";
import { CLAIM_TAG } from "../../cli/src/core/claim-version.ts";
import { fetchTaggedClaim, isPublished, NPM_REGISTRY } from "../../cli/src/core/registry.ts";

/** A package of the test contract whose claim went through every step. */
export const COMPLETE_CLAIM = "bumptip-complete-claim";

/** A contract and where its packages are published: never mixed. */
export interface Mode {
  testData: boolean;
  deployment: Deployment;
  escrow: Escrow;
  /** A `package.json` to try the app with. */
  sample: string;
  isPublic(name: string): Promise<boolean>;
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
  isPublic: (name) => isPublished(NPM_REGISTRY, name),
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
  isPublic: async () => true,
  findClaim: async () => null,
};
