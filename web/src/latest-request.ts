/** Lets only the latest request answer: an older one, or one that was cancelled, is dropped. */
export class LatestRequest {
  #current = 0;

  /** Starts a request, which replaces any other. The result tells whether it is still wanted. */
  start(): () => boolean {
    const request = ++this.#current;
    return () => request === this.#current;
  }

  /** Drops the request under way, if any. */
  cancel(): void {
    this.#current++;
  }
}
