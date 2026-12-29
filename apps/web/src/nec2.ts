// The pinned single-file build also works on hosts without a WebAssembly MIME type.
import { Nec2cError, runNec } from "nec2c-wasm/inline";
import type { Reply } from "@app/engines/shared";

self.onmessage = async ({ data }: MessageEvent<string>) => {
  let reply: Reply;
  try { reply = { text: await runNec(data), code: 0, said: "" }; }
  catch (e) {
    reply = e instanceof Nec2cError
      ? { text: e.output, code: e.exitCode, said: e.stderr || e.stdout }
      : { text: "", code: 1, said: "", lost: String(e) };
  }
  self.postMessage(reply);
};
