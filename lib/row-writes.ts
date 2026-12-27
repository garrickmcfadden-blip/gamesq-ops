type Batch<T> = {
  done: Promise<boolean>;
  finish: (result: boolean | PromiseLike<boolean>) => void;
  next?: Partial<T>;
};

// One instance per table and signed-in session. All edits arriving during a
// row's save share its result until the latest patch has finished.
export class RowWrites<T> {
  private readonly running = new Map<string, Batch<T>>();
  private readonly failed = new Map<string, Partial<T>>();
  private active = true;

  constructor(
    private readonly persist: (id: string, patch: Partial<T>) => Promise<void>,
    private readonly changed: (pending: string[], failed: string[]) => void,
  ) {}

  // A refresh must protect both active writes and edits awaiting manual retry.
  pending(id?: string): boolean {
    return id === undefined
      ? this.running.size > 0 || this.failed.size > 0
      : this.running.has(id) || this.failed.has(id);
  }

  save(id: string, patch: Partial<T>): Promise<boolean> {
    if (!this.active || !id.trim() || !Object.keys(patch).length) return Promise.resolve(false);
    const batch = this.running.get(id);
    if (batch) {
      batch.next = { ...batch.next, ...patch };
      return batch.done;
    }
    const failed = this.failed.get(id);
    if (failed) {
      this.failed.set(id, { ...failed, ...patch });
      return Promise.resolve(false);
    }
    return this.start(id, { ...patch });
  }

  retry(id: string): Promise<boolean> {
    const patch = this.failed.get(id);
    if (!patch) return Promise.resolve(false);
    this.failed.delete(id);
    return this.start(id, patch);
  }

  // Cleanup is permanent. A remount gets a fresh instance. Ignore late
  // responses and leave unsent edits out of the next session.
  invalidate(): void {
    this.active = false;
    for (const batch of this.running.values()) batch.finish(false);
    this.running.clear();
    this.failed.clear();
  }

  private emit() {
    this.changed([...this.running.keys()], [...this.failed.keys()]);
  }

  private start(id: string, patch: Partial<T>): Promise<boolean> {
    let finish!: Batch<T>['finish'];
    const done = new Promise<boolean>(resolve => { finish = resolve; });
    const batch = { done, finish };
    this.running.set(id, batch);
    this.emit();
    void this.drain(id, batch, patch);
    return done;
  }

  private async drain(id: string, batch: Batch<T>, patch: Partial<T>) {
    while (this.active) {
      try {
        await this.persist(id, { ...patch });
      } catch {
        if (!this.active) return;
        this.running.delete(id);
        // Only the unconfirmed patch and newer edits belong in a retry.
        this.failed.set(id, { ...patch, ...batch.next });
        this.emit();
        batch.finish(false);
        return;
      }
      if (!this.active) return;
      if (batch.next) {
        patch = batch.next;
        batch.next = undefined;
        continue;
      }
      this.running.delete(id);
      this.emit();
      // A subscriber can queue another edit during the idle transition.
      batch.finish(this.running.get(id)?.done ?? (this.active && !this.failed.has(id)));
      return;
    }
  }
}
