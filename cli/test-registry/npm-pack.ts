import { execFileSync } from "node:child_process";
import { join } from "node:path";

/** Packs a folder as `npm publish` would, without publishing it. */
export function npmPack(source: string, destination: string): { file: string; integrity: string } {
  const output = execFileSync(
    "npm",
    ["pack", source, "--json", "--pack-destination", destination],
    { encoding: "utf8" },
  );
  // A list or a map of packages, depending on the version of npm.
  const [packed] = Object.values(
    JSON.parse(output) as Record<string, { filename: string; integrity: string }>,
  );
  if (!packed) throw new Error("npm pack produced no tarball");
  return { file: join(destination, packed.filename), integrity: packed.integrity };
}
