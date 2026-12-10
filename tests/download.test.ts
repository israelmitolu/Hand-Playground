import { afterEach, describe, expect, it, vi } from "vitest";
import { download } from "@/lib/hands/download";

/** A response that arrives in `chunks`; if `open`, it never finishes. */
function body(chunks: number[], open = false) {
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (const n of chunks) c.enqueue(new Uint8Array(n));
      if (!open) c.close();
    },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("download", () => {
  it("adds up the bytes of every file and returns them in order", async () => {
    vi.stubGlobal("fetch", async (url: string) => new Response(body(url === "a" ? [10, 20] : [5])));
    const seen: number[] = [];
    const blobs = await download(["a", "b"], { onBytes: (n) => seen.push(n) });
    expect(blobs.map((b) => b.size)).toEqual([30, 5]);
    expect(seen).toHaveLength(3);
    expect(seen).toEqual([...seen].sort((x, y) => x - y));
    expect(seen.at(-1)).toBe(35);
  });

  it("fails on an HTTP error instead of returning the error page", async () => {
    vi.stubGlobal("fetch", async () => new Response("nope", { status: 404 }));
    await expect(download(["a"])).rejects.toThrow("404");
  });

  it("passes the signal on, so a cancel stops the request", async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      init.signal!.throwIfAborted();
      return new Response(body([1], true));
    });
    vi.stubGlobal("fetch", fetchMock);
    const abort = new AbortController();
    abort.abort();
    await expect(download(["a"], { signal: abort.signal })).rejects.toThrow(/abort/i);
  });
});
