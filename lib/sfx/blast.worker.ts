import { BLAST_KINDS, renderBlast } from "./blast";

// Renders every explosion off the main thread (80–200 ms each on a laptop).
self.onmessage = (e: MessageEvent<number>) => {
  for (const kind of BLAST_KINDS) {
    const sides = renderBlast(kind, e.data);
    self.postMessage({ kind, sides }, { transfer: sides.map((s) => s.buffer) });
  }
  self.close();
};
