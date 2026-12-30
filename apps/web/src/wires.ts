import { wireRuntime } from "@app/engines/wire-runtime";
import type { WireTask } from "@app/engines/shared";
import moduleUrl from "../../../vendor/galerkin/galerkin.wasm?url";

let runtime: ReturnType<typeof wireRuntime> | undefined;
self.onmessage = async ({ data }: MessageEvent<WireTask>) => {
  try {
    // Each worker belongs to a single engine. Only Galerkin needs the Wasm file.
    if (!runtime && data.id === "sommerwire") runtime = wireRuntime(new ArrayBuffer(0));
    if (!runtime) {
      const response = await fetch(moduleUrl);
      if (!response.ok) throw new Error("Couldn't load the wire solver. Check your connection and reload the page.");
      runtime = wireRuntime(await response.arrayBuffer());
    }
    self.postMessage(runtime(data));
  } catch (e) { self.postMessage({ lost: String(e) }); }
};
