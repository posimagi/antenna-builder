// Cancellable workers shared by the bundled engines. An aborted solve must release its CPU immediately.
import { Cancelled, EngineError, EngineLost } from "./types.ts";

export interface Runner<Input = string> {
  postMessage(deck: Input): void;
  terminate(): void | Promise<number>;
  ref?(): void;
  unref?(): void;
}

interface Task<Input, Output> { deck: Input; signal: AbortSignal; limit: number; resolve: (r: Output) => void; reject: (e: Error) => void; stop: () => void; worker?: Runner<Input>; timer?: ReturnType<typeof setTimeout> }

export abstract class Pool<Input, Output extends { lost?: string }> {
  private parallel: number;
  private idle: Runner<Input>[] = [];
  private busy = new Map<Runner<Input>, Task<Input, Output>>();
  private waiting: Task<Input, Output>[] = [];
  protected closed = false;

  protected abstract name: string;
  constructor(parallel: number) { this.parallel = parallel; }
  protected abstract spawn(reply: (result: Output) => void, died: (why: string) => void): Runner<Input>;
  /** Stop everything that is running. The engine can't be used after this. */
  async dispose() {
    this.closed = true;
    for (const t of [...this.waiting, ...this.busy.values()]) t.reject(new Cancelled());
    const all = [...this.idle, ...this.busy.keys()];
    this.waiting = []; this.idle = []; this.busy.clear();
    await Promise.all(all.map((w) => w.terminate()));
  }

  // ---------- workers ----------

  protected ask(deck: Input, signal: AbortSignal, limit = 30_000): Promise<Output> {
    if (signal.aborted || this.closed) return Promise.reject(new Cancelled());
    return new Promise<Output>((resolve, reject) => {
      const over = () => { clearTimeout(t.timer); signal.removeEventListener("abort", t.stop); };
      const t: Task<Input, Output> = {
        deck, signal, limit, resolve: (r) => { over(); resolve(r); }, reject: (e) => { over(); reject(e); },
        stop: () => {
          this.waiting = this.waiting.filter((x) => x !== t);
          if (t.worker) this.drop(t.worker); // it can't be interrupted, only ended
          t.reject(new Cancelled());
          this.next();
        },
      };
      signal.addEventListener("abort", t.stop, { once: true });
      this.waiting.push(t);
      this.next();
    });
  }
  private drop(w: Runner<Input>) { this.busy.delete(w); this.idle = this.idle.filter((x) => x !== w); void w.terminate(); }
  private next() {
    while (this.waiting.length && !this.closed && (this.idle.length || this.busy.size < this.parallel)) {
      const t = this.waiting.shift()!;
      if (t.signal.aborted) continue; // its own turn to stop comes next
      let w: Runner<Input>;
      try { w = this.idle.pop() ?? this.start(); } catch (error) { t.reject(error as Error); continue; }
      t.worker = w;
      this.busy.set(w, t);
      w.ref?.(); // the process may end while it is idle, but not while it calculates
      t.timer = setTimeout(() => { this.drop(w); t.reject(new EngineError(`The engine was still busy after ${Math.round(t.limit / 1000)} seconds, so it was stopped.`)); this.next(); }, t.limit);
      try { w.postMessage(t.deck); } catch (error) { this.drop(w); t.reject(error as Error); }
    }
  }
  private start(): Runner<Input> {
    const w = this.spawn((r) => {
      const t = this.busy.get(w);
      if (!t) return; // canceled after it had answered, so it is about to end
      if (r.lost) { this.drop(w); t.reject(new EngineLost(this.name + " couldn't be started.", r.lost)); } else { this.busy.delete(w); this.idle.push(w); w.unref?.(); t.resolve(r); }
      this.next();
    }, (why) => {
      const t = this.busy.get(w);
      this.drop(w);
      t?.reject(new EngineError(this.name + " stopped while it was calculating.", why));
      this.next();
    });
    return w;
  }
}
