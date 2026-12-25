import {
  NPM_DEPLOYMENT,
  TEST_DEPLOYMENT,
  type Deployment,
} from "./core/deployments.ts";
import { NPM_REGISTRY, type Registry } from "./core/registry.ts";
import { TEST_REGISTRY } from "../test-registry/registry.ts";

/** A registry and the contract that trusts its key: never mixed. */
export interface Mode {
  registry: Registry;
  deployment: Deployment;
  /** Who signs versions, for messages. */
  signedBy: string;
  /** Printed first and last by every command, or null for the real path. */
  warning: string | null;
  publishCommand(folder: string): string;
  /** The full command to run next, in the same mode. */
  command(args: string): string;
}

/** The default: npm's registry, and the contract that holds npm's key. */
export const REAL: Mode = {
  registry: NPM_REGISTRY,
  deployment: NPM_DEPLOYMENT,
  signedBy: "npm",
  warning: null,
  publishCommand: (folder) => `npm publish ${quote(folder)} --tag stellar`,
  // `--no`: without the local install, npx would offer whatever package has this name on npm.
  command: (args) => `npx --no bumptip ${args}`,
};

/** Only with `--test-data`: a local registry, and the contract that holds its fake key. */
export const TEST: Mode = {
  registry: TEST_REGISTRY,
  deployment: TEST_DEPLOYMENT,
  signedBy: "the FAKE test registry",
  warning: `*** TEST DATA: nothing below comes from npm. Fake local registry, fake signing key, test contract ${TEST_DEPLOYMENT.contractId} ***`,
  publishCommand: (folder) => `npm run test-registry -- ${quote(folder)}`,
  command: (args) => `npx --no bumptip ${args} --test-data`,
};

/** Temporary folders can hold spaces, depending on the system. */
function quote(path: string): string {
  return /^[\w@%+=:,./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;
}
