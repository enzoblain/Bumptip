/**
 * TEST DATA: put before the command with `node --import`, answers in place of
 * npm. `genuine` has a valid signature by the fake key, and `forged` is a copy
 * of it under another name, so its signature covers something else.
 */
import { answer, emptyRegistry, publish, type Answers } from "../test-registry/registry.ts";
import { NPM_REGISTRY } from "../src/core/registry.ts";

const published = JSON.stringify(
  publish(emptyRegistry(), {
    name: "genuine",
    version: "1.0.0",
    tag: "latest",
    tarball: Buffer.from("contents"),
  }),
).replaceAll(/https:\/\/[^/"]+/g, NPM_REGISTRY.url);
const answers = {
  ...JSON.parse(published),
  ...JSON.parse(published.replaceAll("genuine", "forged")),
} as Answers;

globalThis.fetch = async (url) => answer(answers, String(url));
