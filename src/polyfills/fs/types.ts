/**
 * Opens a local file as a stream.
 * @param path - The path of the file.
 * @param signal - Closes the file when it aborts, also while the stream has a
 * reader. Only Node.js uses it.
 */
export type ReadFile = (
  path: string,
  signal?: AbortSignal,
) => Promise<ReadableStream<Uint8Array>>;
