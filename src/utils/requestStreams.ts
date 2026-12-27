import { conditions } from "#conditions";
import { asBytes, concatChunks } from "./live";

/**
 * Whether `fetch` can send a stream while it is being produced. The server
 * runtimes and Chromium can. Firefox sends the text "[object ReadableStream]"
 * instead, which shows as the content type that text gives the request, and a
 * browser that does not read `duplex` cannot send a stream either.
 * @returns `true` when a stream can be the body of a request.
 */
export function canSendStreams(): boolean {
  if (!conditions.browser) return true;
  let readsDuplex = false;
  const request = new Request("http://localhost", {
    method: "POST",
    body: new ReadableStream(),
    get duplex() {
      readsDuplex = true;
      return "half";
    },
  } as RequestInit);
  return readsDuplex && !request.headers.has("Content-Type");
}

/**
 * The bytes of a request body, for a `fetch` that cannot send the stream. The
 * request can then start only when the stream has ended.
 * @param stream - The body to read to its end.
 * @param signal - The signal of the request. When it aborts, the wait for the
 * end of the stream is over, and `fetch` rejects with its reason.
 * @returns A promise that resolves to the bytes.
 * @throws TypeError when a chunk is not bytes.
 */
export async function readRequestBody(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const stop = () => void reader.cancel().catch(() => undefined);
  if (signal?.aborted) stop();
  signal?.addEventListener("abort", stop, { once: true });
  try {
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return concatChunks(chunks);
      chunks.push(asBytes(value));
    }
  } finally {
    signal?.removeEventListener("abort", stop);
  }
}
