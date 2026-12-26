import { useMemo, useRef, useState } from "preact/hooks";
import { retry } from "../../../cli/src/core/retry.ts";
import { mapLimited } from "../concurrency.ts";
import { LatestRequest } from "../latest-request.ts";
import type { Mode } from "../mode.ts";
import type { Dependencies, Skipped, SkipReason } from "../package-json.ts";
import { selectPackages, type Availability } from "../payment.ts";

/** Enough to fill a payment, without asking npm about thousands of names. */
export const MAX_CHECKED = 300;
const NPM_REQUESTS = 8;

/** A package that gets nothing, for a reason the visitor did not choose. */
export interface SkippedPackage extends Skipped {
  reason: Exclude<SkipReason, "left-out">;
}

/** The packages of a `package.json`: what npm says about each, and which ones the visitor leaves out. */
export function usePackageList({ findPackage }: Pick<Mode, "findPackage">) {
  const [dependencies, setDependencies] = useState<Dependencies | null>(null);
  const [availability, setAvailability] = useState<ReadonlyMap<string, Availability>>(new Map());
  const [checking, setChecking] = useState(false);
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(new Set());
  /** Never cleared: they stay true whatever the list. */
  const authorPages = useRef(new Map<string, string | null>()).current;
  const requests = useRef(new LatestRequest()).current;

  const selection = useMemo(
    () => selectPackages(dependencies?.names ?? [], availability, leftOut),
    [dependencies, availability, leftOut],
  );
  // Packages left out keep their line in the list, to be taken back.
  const skipped = [...(dependencies?.skipped ?? []), ...selection.skipped].filter(
    (line): line is SkippedPackage => line.reason !== "left-out",
  );

  /**
   * Asks npm about each package. `known` answers are kept.
   *
   * @returns false if another list replaced this one meanwhile.
   */
  const check = async (found: Dependencies, known = new Map<string, Availability>()) => {
    const isLatest = requests.start();
    setDependencies(found);
    setAvailability(known);
    setChecking(true);
    const answers = new Map(known);
    const names = found.names.slice(0, MAX_CHECKED).filter((name) => !answers.has(name));
    await mapLimited(names, NPM_REQUESTS, async (name) => {
      if (!isLatest()) return;
      let answer: Availability;
      try {
        const found = await retry(() => findPackage(name), [1000]);
        if (found) authorPages.set(name, found.authorPage);
        answer = found ? "public" : "not-public";
      } catch {
        answer = "unchecked";
      }
      answers.set(name, answer);
      if (isLatest()) setAvailability(new Map(answers));
    });
    if (!isLatest()) return false;
    setChecking(false);
    return true;
  };

  return {
    dependencies,
    checking,
    /** How far the questions to npm are. */
    progress: {
      checked: dependencies?.names.filter((name) => availability.has(name)).length ?? 0,
      total: Math.min(dependencies?.names.length ?? 0, MAX_CHECKED),
    },
    /** The packages to pay, in the order of the file. */
    paid: selection.paid,
    skipped,
    leftOut,
    /** Where the author of a package can be written to, if npm said so. */
    findAuthorPage: (name: string) => authorPages.get(name) ?? null,
    /** Shows a new list, with every package taken. */
    open(found: Dependencies) {
      setLeftOut(new Set());
      return check(found);
    },
    /** Asks npm again about the packages it did not answer for. */
    async checkAgain() {
      if (!dependencies) return false;
      return check(
        dependencies,
        new Map([...availability].filter(([, answer]) => answer !== "unchecked")),
      );
    },
    /** Leaves a package out of the payment, or takes it back. */
    setIncluded(name: string, included: boolean) {
      const next = new Set(leftOut);
      if (included) next.delete(name);
      else next.add(name);
      setLeftOut(next);
    },
    /** Drops the list, to choose another file. */
    close() {
      requests.cancel();
      setChecking(false);
      setDependencies(null);
    },
  };
}

/** What {@link usePackageList} gives to the components that show the list. */
export type PackageList = ReturnType<typeof usePackageList>;
