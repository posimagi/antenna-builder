// Wait for a ready worker before handing its port to the editor. Try one new worker after a failure.
export class Connection {
  private worker?: Worker;
  private timer?: number;
  private gone = () => {};

  onSolverGone = (run: () => void) => { this.gone = run; };

  connect = () => {
    this.stop();
    this.start(true);
  };

  private stop() {
    clearTimeout(this.timer);
    this.worker?.terminate();
    this.worker = undefined;
  }

  private start(retry: boolean) {
    let worker: Worker;
    try { worker = new Worker(new URL("./solver.ts", import.meta.url), { type: "module" }); }
    catch { this.gone(); return; }
    this.worker = worker;
    const fail = () => {
      if (this.worker !== worker) return;
      this.stop();
      if (retry) this.start(false);
      else this.gone();
    };
    this.timer = window.setTimeout(fail, 20_000);
    worker.onerror = e => { e.preventDefault(); fail(); };
    worker.onmessageerror = fail;
    worker.onmessage = e => {
      if (this.worker !== worker || e.data !== "ready") return;
      clearTimeout(this.timer);
      const { port1, port2 } = new MessageChannel();
      worker.postMessage("connect", [port1]);
      window.postMessage("solver-port", location.origin, [port2]);
    };
  }
}
