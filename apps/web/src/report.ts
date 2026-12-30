import { exchange, type External } from "./exchange.ts";
import type { SolveRequest } from "@app/analysis";

let session: ReturnType<typeof exchange> | undefined;
self.onmessage = async ({ data }: MessageEvent<{ kind: External; q: SolveRequest } | string>) => {
  try {
    if (typeof data === "string") {
      if (!session) throw new Error("Prepare the input first.");
      self.postMessage({ value: await session.read(data) });
    } else {
      session = exchange(data.kind, data.q);
      self.postMessage({ value: session.deck });
    }
  } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
};
