/**
 * The browser's locks (`navigator.locks`), which Node 22 does not have. Like the
 * real ones, a request waits for its turn unless it asks for `ifAvailable`.
 * Only exclusive locks, the default.
 */
export function createLocks(): Pick<LockManager, "request"> {
  /** What each name is held for: the last request that runs or waits. */
  const last = new Map<string, Promise<unknown>>();
  const request = async (
    name: string,
    ...rest: [LockGrantedCallback<unknown>] | [LockOptions, LockGrantedCallback<unknown>]
  ) => {
    const [{ ifAvailable = false }, run] = rest.length === 1 ? [{}, rest[0]] : rest;
    const previous = last.get(name);
    if (previous && ifAvailable) return run(null);
    const work = (async () => {
      // A request that failed frees the lock as well.
      await previous?.catch(() => {});
      return run({ name, mode: "exclusive" });
    })();
    last.set(name, work);
    try {
      return await work;
    } finally {
      if (last.get(name) === work) last.delete(name);
    }
  };
  return { request };
}
