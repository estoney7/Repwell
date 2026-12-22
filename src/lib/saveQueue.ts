/**
 * Writes the newest version of one record, one write at a time (2.46).
 *
 * iPhone can drop the connection to the on device database while the app is in the
 * background, and the first write after that fails even though the next one works. Each
 * draft holds the whole record, so only the newest needs writing: a failed write is tried
 * again straight away, then every few seconds, and never stops later ones from saving.
 */
export class SaveQueue<T> {
  /** Newest version not written yet. */
  private latest: { value: T } | null = null;
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private failed = false;
  private stopped = false;

  constructor(
    private write: (value: T) => Promise<unknown>,
    /** Told when saving starts to fail (with the version not saved) and when it works again. */
    private onState: (failed: boolean, value: T) => void = () => {},
    /** Waits before the quick retries, and between the slow ones after that, in ms. */
    private quick = [80, 400],
    private slow = 3000
  ) {}

  push(value: T) {
    this.latest = { value };
    void this.run().catch(() => {});
  }

  /** Resolves once everything is written; rejects if the phone still refuses. */
  async flush(): Promise<void> {
    if (this.latest || this.running) await this.run();
  }

  start() {
    this.stopped = false;
  }

  /** No more retries on a timer, for when the screen goes away. */
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private run(): Promise<void> {
    clearTimeout(this.timer);
    this.running ??= this.loop().finally(() => (this.running = null));
    return this.running;
  }

  private async loop() {
    let tries = 0;
    while (this.latest) {
      const job = this.latest;
      try {
        await this.write(job.value);
        if (this.latest === job) this.latest = null;
        tries = 0;
        if (this.failed) this.onState((this.failed = false), job.value);
      } catch (e) {
        if (tries < this.quick.length) {
          await new Promise((r) => setTimeout(r, this.quick[tries++]));
          continue;
        }
        this.failed = true;
        this.onState(true, this.latest?.value ?? job.value);
        if (!this.stopped) this.timer = setTimeout(() => void this.run().catch(() => {}), this.slow);
        throw e;
      }
    }
  }
}
