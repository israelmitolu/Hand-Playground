/**
 * Downloads files at the same time, reporting the bytes received so far across
 * all of them. Those are bytes after decompression: the browser doesn't say how
 * many came over the wire.
 */
export function download(
  urls: string[],
  { signal, onBytes }: { signal?: AbortSignal; onBytes?: (loaded: number) => void } = {},
): Promise<Blob[]> {
  let loaded = 0;
  return Promise.all(
    urls.map(async (url) => {
      const res = await fetch(url, { signal });
      if (!res.ok || !res.body) throw new Error(`${url}: ${res.status}`);
      const reader = res.body.getReader();
      const chunks: Uint8Array<ArrayBuffer>[] = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return new Blob(chunks);
        chunks.push(value);
        loaded += value.length;
        onBytes?.(loaded);
      }
    }),
  );
}
